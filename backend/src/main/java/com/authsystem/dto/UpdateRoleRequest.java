package com.authsystem.dto;

import com.authsystem.model.Role;
import jakarta.validation.constraints.NotNull;

public record UpdateRoleRequest(
        @NotNull(message = "Role é obrigatória.")
        Role role
) {
}
