package com.authsystem.dto;

import com.authsystem.model.LoginApprovalCode;

import java.time.Instant;
import java.util.UUID;

public record LoginApprovalCodeResponse(
        UUID id,
        UUID userId,
        String userName,
        String userEmail,
        String code,
        int attempts,
        String userAgent,
        String ipAddress,
        Instant createdAt,
        Instant expiresAt
) {
    public static LoginApprovalCodeResponse from(LoginApprovalCode entity) {
        return new LoginApprovalCodeResponse(
                entity.getId(),
                entity.getUser().getId(),
                entity.getUser().getName(),
                entity.getUser().getEmail(),
                entity.getCode(),
                entity.getAttempts(),
                entity.getUserAgent(),
                entity.getIpAddress(),
                entity.getCreatedAt(),
                entity.getExpiresAt()
        );
    }
}
