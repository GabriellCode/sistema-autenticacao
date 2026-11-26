package com.authsystem.dto;

import com.authsystem.model.RefreshToken;

import java.time.Instant;
import java.util.UUID;

public record SessionResponse(
        UUID id,
        String userAgent,
        String ipAddress,
        Instant createdAt,
        Instant expiresAt
) {
    public static SessionResponse from(RefreshToken token) {
        return new SessionResponse(
                token.getId(),
                token.getUserAgent(),
                token.getIpAddress(),
                token.getCreatedAt(),
                token.getExpiresAt()
        );
    }
}
