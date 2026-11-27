package com.authsystem.service;

import com.authsystem.dto.AuthResponse;
import com.authsystem.dto.LoginRequest;
import com.authsystem.dto.LoginResultResponse;
import com.authsystem.dto.RegisterRequest;
import com.authsystem.dto.UserResponse;
import com.authsystem.dto.VerifyLoginCodeRequest;
import com.authsystem.exception.AuthException;
import com.authsystem.exception.ResourceConflictException;
import com.authsystem.model.LoginApprovalCode;
import com.authsystem.model.RefreshToken;
import com.authsystem.model.RevokedAccessToken;
import com.authsystem.model.Role;
import com.authsystem.model.User;
import com.authsystem.repository.LoginApprovalCodeRepository;
import com.authsystem.repository.RefreshTokenRepository;
import com.authsystem.repository.RevokedAccessTokenRepository;
import com.authsystem.repository.UserRepository;
import com.authsystem.security.JwtService;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.UUID;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final int MAX_CODE_ATTEMPTS = 5;

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final LoginApprovalCodeRepository loginApprovalCodeRepository;
    private final RevokedAccessTokenRepository revokedAccessTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final long loginCodeExpirationSeconds;
    private final SecureRandom secureRandom = new SecureRandom();

    public AuthService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            LoginApprovalCodeRepository loginApprovalCodeRepository,
            RevokedAccessTokenRepository revokedAccessTokenRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService,
            @Value("${app.login-code.expiration-seconds:300}") long loginCodeExpirationSeconds
    ) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.loginApprovalCodeRepository = loginApprovalCodeRepository;
        this.revokedAccessTokenRepository = revokedAccessTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.loginCodeExpirationSeconds = loginCodeExpirationSeconds;
    }

    @Transactional
    public LoginResultResponse register(RegisterRequest request, String userAgent, String ipAddress) {
        String normalizedEmail = request.email().trim().toLowerCase();
        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new ResourceConflictException("Já existe uma conta cadastrada com este e-mail.");
        }

        User user = new User(
                request.name().trim(),
                normalizedEmail,
                passwordEncoder.encode(request.password()),
                Role.ROLE_USER
        );
        User savedUser = userRepository.save(user);
        return createAdminApprovalChallenge(savedUser, userAgent, ipAddress);
    }

    @Transactional
    public LoginResultResponse login(LoginRequest request, String userAgent, String ipAddress) {
        String normalizedEmail = request.email().trim().toLowerCase();
        User user = userRepository.findByEmailIgnoreCase(normalizedEmail)
                .orElseThrow(() -> new AuthException("E-mail ou senha inválidos."));

        if (!user.isEnabled()) {
            throw new AuthException("Conta desativada.", HttpStatus.FORBIDDEN);
        }

        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new AuthException("E-mail ou senha inválidos.");
        }

        // Apenas administradores entram diretamente sem código de aprovação
        if (user.getRole() == Role.ROLE_ADMIN) {
            AuthResponse auth = issueTokenPair(user, userAgent, ipAddress);
            return LoginResultResponse.authenticated(auth);
        }

        return createAdminApprovalChallenge(user, userAgent, ipAddress);
    }

    @Transactional(noRollbackFor = AuthException.class)
    public AuthResponse verifyLoginCode(VerifyLoginCodeRequest request, String userAgent, String ipAddress) {
        LoginApprovalCode challenge = loginApprovalCodeRepository.findByIdWithUser(request.challengeId())
                .orElseThrow(() -> new AuthException("Solicitação de login não encontrada."));

        if (challenge.isUsed()) {
            throw new AuthException("Este código de aprovação já foi utilizado.");
        }

        if (challenge.isRevoked()) {
            throw new AuthException("Este código de aprovação foi revogado ou bloqueado. Faça login novamente.");
        }

        if (challenge.isExpired()) {
            challenge.setRevoked(true);
            loginApprovalCodeRepository.save(challenge);
            throw new AuthException("Código de aprovação expirado. Faça login novamente para gerar um novo código.");
        }

        User user = challenge.getUser();
        if (!user.isEnabled()) {
            throw new AuthException("Conta desativada.", HttpStatus.FORBIDDEN);
        }

        byte[] expectedBytes = challenge.getCode().getBytes(StandardCharsets.UTF_8);
        byte[] providedBytes = request.code().trim().getBytes(StandardCharsets.UTF_8);
        if (!MessageDigest.isEqual(expectedBytes, providedBytes)) {
            challenge.incrementAttempts();
            if (challenge.getAttempts() >= MAX_CODE_ATTEMPTS) {
                challenge.setRevoked(true);
                loginApprovalCodeRepository.save(challenge);
                throw new AuthException("Limite de tentativas excedido. Código bloqueado; faça login novamente.");
            }
            loginApprovalCodeRepository.save(challenge);
            int remaining = MAX_CODE_ATTEMPTS - challenge.getAttempts();
            throw new AuthException("Código incorreto. Tentativas restantes: " + remaining + ".");
        }

        challenge.setUsed(true);
        challenge.setUsedAt(Instant.now());
        loginApprovalCodeRepository.save(challenge);

        return issueTokenPair(user, userAgent, ipAddress);
    }

    @Transactional(noRollbackFor = AuthException.class)
    public AuthResponse refresh(String rawRefreshToken, String userAgent, String ipAddress) {
        String tokenHash = jwtService.hashToken(rawRefreshToken.trim());

        RefreshToken storedToken = refreshTokenRepository.findByTokenHashWithUser(tokenHash)
                .orElseThrow(() -> new AuthException("Refresh token inválido."));

        User user = storedToken.getUser();
        Instant now = Instant.now();

        if (storedToken.isRevoked()) {
            int revokedCount = refreshTokenRepository.revokeAllActiveByUserId(user.getId(), now);
            user.incrementTokenVersion();
            userRepository.save(user);
            log.warn("Reutilização de refresh token revogado detectada para o usuário {} ({} sessões encerradas e Access Tokens invalidados).",
                    user.getEmail(), revokedCount);
            throw new AuthException("Refresh token já utilizado ou revogado. Todas as sessões foram encerradas por segurança.");
        }

        if (storedToken.isExpired()) {
            storedToken.setRevoked(true);
            storedToken.setRevokedAt(now);
            refreshTokenRepository.save(storedToken);
            throw new AuthException("Refresh token expirado. Faça login novamente.");
        }

        if (!user.isEnabled()) {
            throw new AuthException("Conta desativada.", HttpStatus.FORBIDDEN);
        }

        String newRawRefreshToken = jwtService.generateOpaqueRefreshToken();
        String newTokenHash = jwtService.hashToken(newRawRefreshToken);

        storedToken.setRevoked(true);
        storedToken.setRevokedAt(now);
        storedToken.setReplacedByTokenHash(newTokenHash);
        refreshTokenRepository.save(storedToken);

        RefreshToken nextToken = new RefreshToken(
                user,
                newTokenHash,
                jwtService.calculateRefreshTokenExpiry(),
                truncate(userAgent, 255),
                truncate(ipAddress, 64)
        );
        refreshTokenRepository.save(nextToken);

        String newAccessToken = jwtService.generateAccessToken(user);
        return AuthResponse.bearer(
                newAccessToken,
                newRawRefreshToken,
                jwtService.getAccessExpirationSeconds(),
                UserResponse.from(user)
        );
    }

    @Transactional
    public void logout(String rawRefreshToken, String authorizationHeader) {
        String tokenHash = jwtService.hashToken(rawRefreshToken.trim());
        refreshTokenRepository.findByTokenHashWithUser(tokenHash).ifPresent(token -> {
            if (!token.isRevoked()) {
                token.setRevoked(true);
                token.setRevokedAt(Instant.now());
                refreshTokenRepository.save(token);
            }
        });

        revokeAccessTokenFromHeader(authorizationHeader);
    }

    @Transactional
    public int logoutAll(UUID userId) {
        int revoked = refreshTokenRepository.revokeAllActiveByUserId(userId, Instant.now());
        userRepository.findById(userId).ifPresent(user -> {
            user.incrementTokenVersion();
            userRepository.save(user);
        });
        return revoked;
    }

    private void revokeAccessTokenFromHeader(String authorizationHeader) {
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            return;
        }
        String rawAccessToken = authorizationHeader.substring("Bearer ".length()).trim();
        if (rawAccessToken.isEmpty()) {
            return;
        }
        try {
            Claims claims = jwtService.parseAndValidateAccessToken(rawAccessToken);
            String jti = claims.getId();
            if (jti != null && !jti.isBlank() && !revokedAccessTokenRepository.existsByJti(jti)) {
                UUID userId = UUID.fromString(claims.getSubject());
                Instant expiresAt = claims.getExpiration().toInstant();
                revokedAccessTokenRepository.save(new RevokedAccessToken(jti, userId, expiresAt));
            }
            revokedAccessTokenRepository.deleteExpired(Instant.now());
        } catch (JwtException | IllegalArgumentException ex) {
            // Access token já inválido ou expirado: nada a revogar
        }
    }

    private LoginResultResponse createAdminApprovalChallenge(User user, String userAgent, String ipAddress) {
        loginApprovalCodeRepository.revokePendingByUserId(user.getId());

        String code = String.format("%06d", secureRandom.nextInt(1_000_000));
        Instant expiresAt = Instant.now().plusSeconds(loginCodeExpirationSeconds);

        LoginApprovalCode challenge = new LoginApprovalCode(
                user,
                code,
                expiresAt,
                truncate(userAgent, 255),
                truncate(ipAddress, 64)
        );
        LoginApprovalCode saved = loginApprovalCodeRepository.save(challenge);
        log.info("Código de aprovação de login gerado para {} -> {} (expira em {}s)",
                user.getEmail(), code, loginCodeExpirationSeconds);

        return LoginResultResponse.pendingAdminCode(saved.getId(), loginCodeExpirationSeconds, UserResponse.from(user));
    }

    private AuthResponse issueTokenPair(User user, String userAgent, String ipAddress) {
        String accessToken = jwtService.generateAccessToken(user);
        String rawRefreshToken = jwtService.generateOpaqueRefreshToken();
        String refreshTokenHash = jwtService.hashToken(rawRefreshToken);

        RefreshToken refreshToken = new RefreshToken(
                user,
                refreshTokenHash,
                jwtService.calculateRefreshTokenExpiry(),
                truncate(userAgent, 255),
                truncate(ipAddress, 64)
        );
        refreshTokenRepository.save(refreshToken);

        return AuthResponse.bearer(
                accessToken,
                rawRefreshToken,
                jwtService.getAccessExpirationSeconds(),
                UserResponse.from(user)
        );
    }

    private String truncate(String value, int maxLen) {
        if (value == null || value.isBlank()) {
            return "Desconhecido";
        }
        String trimmed = value.trim();
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }
}
