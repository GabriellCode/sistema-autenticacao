package com.authsystem.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

import java.util.UUID;

public record VerifyLoginCodeRequest(
        @NotNull(message = "challengeId é obrigatório.")
        UUID challengeId,

        @NotBlank(message = "Código de aprovação é obrigatório.")
        @Pattern(regexp = "^\\d{6}$", message = "O código deve conter exatamente 6 dígitos numéricos.")
        String code
) {
}
