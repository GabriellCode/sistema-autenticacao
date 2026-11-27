package com.authsystem.controller;

import com.authsystem.dto.CreateUserRequest;
import com.authsystem.dto.LoginApprovalCodeResponse;
import com.authsystem.dto.UpdateRoleRequest;
import com.authsystem.dto.UserResponse;
import com.authsystem.service.UserService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminController {

    private final UserService userService;

    public AdminController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping("/users")
    public ResponseEntity<List<UserResponse>> listUsers() {
        return ResponseEntity.ok(userService.listAllUsers());
    }

    @PostMapping("/users")
    public ResponseEntity<UserResponse> createUser(@Valid @RequestBody CreateUserRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(userService.createUserByAdmin(request));
    }

    @PatchMapping("/users/{id}/role")
    public ResponseEntity<UserResponse> updateRole(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateRoleRequest request
    ) {
        return ResponseEntity.ok(userService.updateUserRole(id, request.role()));
    }

    @GetMapping("/login-codes")
    public ResponseEntity<List<LoginApprovalCodeResponse>> listPendingLoginCodes() {
        return ResponseEntity.ok(userService.listPendingLoginCodes());
    }

    @DeleteMapping("/login-codes/{id}")
    public ResponseEntity<Map<String, String>> revokeLoginCode(@PathVariable UUID id) {
        userService.revokeLoginCode(id);
        return ResponseEntity.ok(Map.of("message", "Código de aprovação revogado com sucesso."));
    }
}
