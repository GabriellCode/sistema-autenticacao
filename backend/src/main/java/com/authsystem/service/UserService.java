package com.authsystem.service;

import com.authsystem.dto.CreateUserRequest;
import com.authsystem.dto.LoginApprovalCodeResponse;
import com.authsystem.dto.SessionResponse;
import com.authsystem.dto.UserResponse;
import com.authsystem.exception.ResourceConflictException;
import com.authsystem.exception.ResourceNotFoundException;
import com.authsystem.model.LoginApprovalCode;
import com.authsystem.model.Role;
import com.authsystem.model.User;
import com.authsystem.repository.LoginApprovalCodeRepository;
import com.authsystem.repository.RefreshTokenRepository;
import com.authsystem.repository.UserRepository;
import org.springframework.data.domain.Sort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class UserService {

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final LoginApprovalCodeRepository loginApprovalCodeRepository;
    private final PasswordEncoder passwordEncoder;

    public UserService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            LoginApprovalCodeRepository loginApprovalCodeRepository,
            PasswordEncoder passwordEncoder
    ) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.loginApprovalCodeRepository = loginApprovalCodeRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Transactional(readOnly = true)
    public UserResponse getById(UUID userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Usuário não encontrado."));
        return UserResponse.from(user);
    }

    @Transactional(readOnly = true)
    public List<SessionResponse> listActiveSessions(UUID userId) {
        return refreshTokenRepository
                .findByUserIdAndRevokedFalseAndExpiresAtAfterOrderByCreatedAtDesc(userId, Instant.now())
                .stream()
                .map(SessionResponse::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<UserResponse> listAllUsers() {
        return userRepository.findAll(Sort.by(Sort.Direction.DESC, "createdAt"))
                .stream()
                .map(UserResponse::from)
                .toList();
    }

    @Transactional
    public UserResponse createUserByAdmin(CreateUserRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase();
        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new ResourceConflictException("Já existe uma conta cadastrada com este e-mail.");
        }

        Role assignedRole = request.role() != null ? request.role() : Role.ROLE_USER;
        User user = new User(
                request.name().trim(),
                normalizedEmail,
                passwordEncoder.encode(request.password()),
                assignedRole
        );
        return UserResponse.from(userRepository.save(user));
    }

    @Transactional
    public UserResponse updateUserRole(UUID targetUserId, Role newRole) {
        User user = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ResourceNotFoundException("Usuário não encontrado."));
        user.setRole(newRole);
        return UserResponse.from(userRepository.save(user));
    }

    @Transactional(readOnly = true)
    public List<LoginApprovalCodeResponse> listPendingLoginCodes() {
        return loginApprovalCodeRepository.findAllActivePendingWithUser(Instant.now())
                .stream()
                .map(LoginApprovalCodeResponse::from)
                .toList();
    }

    @Transactional
    public void revokeLoginCode(UUID codeId) {
        LoginApprovalCode code = loginApprovalCodeRepository.findById(codeId)
                .orElseThrow(() -> new ResourceNotFoundException("Código de aprovação não encontrado."));
        code.setRevoked(true);
        loginApprovalCodeRepository.save(code);
    }
}
