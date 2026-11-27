package com.authsystem.dto;

import java.util.UUID;

public record LoginResultResponse(
        boolean requiresAdminCode,
        UUID challengeId,
        Long codeExpiresIn,
        String message,
        String accessToken,
        String refreshToken,
        String tokenType,
        Long expiresIn,
        UserResponse user
) {
    public static LoginResultResponse authenticated(AuthResponse auth) {
        return new LoginResultResponse(
                false,
                null,
                null,
                "Autenticação realizada com sucesso.",
                auth.accessToken(),
                auth.refreshToken(),
                auth.tokenType(),
                auth.expiresIn(),
                auth.user()
        );
    }

    public static LoginResultResponse pendingAdminCode(UUID challengeId, long codeExpiresInSeconds, UserResponse user) {
        return new LoginResultResponse(
                true,
                challengeId,
                codeExpiresInSeconds,
                "Código de aprovação enviado ao administrador. Solicite o código de 6 dígitos ao admin para concluir o login.",
                null,
                null,
                null,
                null,
                user
        );
    }
}
