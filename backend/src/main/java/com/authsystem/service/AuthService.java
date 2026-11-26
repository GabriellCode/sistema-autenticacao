package com.authsystem.service;

import com.authsystem.dto.AuthResponse;
import com.authsystem.dto.LoginRequest;
import com.authsystem.dto.RegisterRequest;
import com.authsystem.dto.UserResponse;
import com.authsystem.exception.AuthException;
import com.authsystem.exception.ResourceConflictException;
import com.authsystem.model.RefreshToken;
import com.authsystem.model.Role;
import com.authsystem.model.User;
import com.authsystem.repository.RefreshTokenRepository;
import com.authsystem.repository.UserRepository;
import com.authsystem.security.JwtService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.UUID;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public AuthService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService
    ) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request, String userAgent, String ipAddress) {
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
        return issueTokenPair(savedUser, userAgent, ipAddress);
    }

    @Transactional
    public AuthResponse login(LoginRequest request, String userAgent, String ipAddress) {
        String normalizedEmail = request.email().trim().toLowerCase();
        User user = userRepository.findByEmailIgnoreCase(normalizedEmail)
                .orElseThrow(() -> new AuthException("E-mail ou senha inválidos."));

        if (!user.isEnabled()) {
            throw new AuthException("Conta desativada.", HttpStatus.FORBIDDEN);
        }

        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new AuthException("E-mail ou senha inválidos.");
        }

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
            // Token reuse detection: revoke every active session of this user
            int revokedCount = refreshTokenRepository.revokeAllActiveByUserId(user.getId(), now);
            log.warn("Reutilização de refresh token revogado detectada para o usuário {} ({} sessões encerradas).",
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
    public void logout(String rawRefreshToken) {
        String tokenHash = jwtService.hashToken(rawRefreshToken.trim());
        refreshTokenRepository.findByTokenHashWithUser(tokenHash).ifPresent(token -> {
            if (!token.isRevoked()) {
                token.setRevoked(true);
                token.setRevokedAt(Instant.now());
                refreshTokenRepository.save(token);
            }
        });
    }

    @Transactional
    public int logoutAll(UUID userId) {
        return refreshTokenRepository.revokeAllActiveByUserId(userId, Instant.now());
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
