package com.authsystem.security;

import com.authsystem.model.Role;

import java.util.UUID;

public record AuthenticatedUser(
        UUID id,
        String name,
        String email,
        Role role
) {
}
