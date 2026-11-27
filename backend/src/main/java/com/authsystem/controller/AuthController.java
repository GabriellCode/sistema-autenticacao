package com.authsystem.controller;

import com.authsystem.dto.AuthResponse;
import com.authsystem.dto.LoginRequest;
import com.authsystem.dto.LoginResultResponse;
import com.authsystem.dto.LogoutRequest;
import com.authsystem.dto.RefreshTokenRequest;
import com.authsystem.dto.RegisterRequest;
import com.authsystem.dto.VerifyLoginCodeRequest;
import com.authsystem.security.AuthenticatedUser;
import com.authsystem.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/register")
    public ResponseEntity<LoginResultResponse> register(
            @Valid @RequestBody RegisterRequest request,
            HttpServletRequest httpRequest
    ) {
        LoginResultResponse response = authService.register(
                request,
                httpRequest.getHeader("User-Agent"),
                extractClientIp(httpRequest)
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/login")
    public ResponseEntity<LoginResultResponse> login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest httpRequest
    ) {
        LoginResultResponse response = authService.login(
                request,
                httpRequest.getHeader("User-Agent"),
                extractClientIp(httpRequest)
        );
        HttpStatus status = response.requiresAdminCode() ? HttpStatus.ACCEPTED : HttpStatus.OK;
        return ResponseEntity.status(status).body(response);
    }

    @PostMapping("/login/verify")
    public ResponseEntity<AuthResponse> verifyLoginCode(
            @Valid @RequestBody VerifyLoginCodeRequest request,
            HttpServletRequest httpRequest
    ) {
        AuthResponse response = authService.verifyLoginCode(
                request,
                httpRequest.getHeader("User-Agent"),
                extractClientIp(httpRequest)
        );
        return ResponseEntity.ok(response);
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthResponse> refresh(
            @Valid @RequestBody RefreshTokenRequest request,
            HttpServletRequest httpRequest
    ) {
        AuthResponse response = authService.refresh(
                request.refreshToken(),
                httpRequest.getHeader("User-Agent"),
                extractClientIp(httpRequest)
        );
        return ResponseEntity.ok(response);
    }

    @PostMapping("/logout")
    public ResponseEntity<Map<String, String>> logout(
            @Valid @RequestBody LogoutRequest request,
            HttpServletRequest httpRequest
    ) {
        authService.logout(request.refreshToken(), httpRequest.getHeader(HttpHeaders.AUTHORIZATION));
        return ResponseEntity.ok(Map.of("message", "Sessão encerrada com sucesso."));
    }

    @PostMapping("/logout-all")
    public ResponseEntity<Map<String, Object>> logoutAll(@AuthenticationPrincipal AuthenticatedUser currentUser) {
        int revoked = authService.logoutAll(currentUser.id());
        return ResponseEntity.ok(Map.of(
                "message", "Todas as sessões ativas foram revogadas.",
                "revokedSessions", revoked
        ));
    }

    private String extractClientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }
}
