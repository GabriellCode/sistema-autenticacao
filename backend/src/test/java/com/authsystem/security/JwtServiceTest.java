package com.authsystem.security;

import com.authsystem.config.JwtProperties;
import com.authsystem.model.Role;
import com.authsystem.model.User;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DisplayName("JwtService - Testes Unitários")
class JwtServiceTest {

    private static final String VALID_SECRET =
            "dGVzdC1zZWNyZXQta2V5LWZvci1qd3QtYXV0aC1zeXN0ZW0tMjU2LWJpdHMtc3Ryb25nIQ==";

    private static final String OTHER_SECRET =
            "YW5vdGhlci1kaWZmZXJlbnQtc2VjcmV0LWtleS1mb3Itc2lnbmF0dXJlLWlzb2xhdGlvbiE=";

    private JwtService createService(String secret, long accessExpMs, long refreshExpMs) {
        JwtProperties props = new JwtProperties();
        props.setSecret(secret);
        props.setAccessExpirationMs(accessExpMs);
        props.setRefreshExpirationMs(refreshExpMs);
        return new JwtService(props);
    }

    private User sampleUser() {
        User user = new User("Ana Paula", "ana@example.com", "hashed-password", Role.ROLE_USER);
        user.setId(UUID.randomUUID());
        return user;
    }

    @Test
    @DisplayName("Deve gerar Access Token JWT válido com todas as claims esperadas")
    void shouldGenerateValidAccessTokenWithExpectedClaims() {
        JwtService jwtService = createService(VALID_SECRET, 900_000L, 604_800_000L);
        User user = sampleUser();

        String token = jwtService.generateAccessToken(user);
        Claims claims = jwtService.parseAndValidateAccessToken(token);

        assertThat(claims.getSubject()).isEqualTo(user.getId().toString());
        assertThat(claims.get("email", String.class)).isEqualTo("ana@example.com");
        assertThat(claims.get("name", String.class)).isEqualTo("Ana Paula");
        assertThat(claims.get("role", String.class)).isEqualTo("ROLE_USER");
        assertThat(claims.get("tv", Number.class).longValue()).isEqualTo(user.getTokenVersion());
        assertThat(claims.getId()).isNotBlank();
        assertThat(claims.getIssuedAt()).isNotNull();
        assertThat(claims.getExpiration()).isAfter(claims.getIssuedAt());
    }

    @Test
    @DisplayName("Deve rejeitar Access Token adulterado")
    void shouldRejectTamperedAccessToken() {
        JwtService jwtService = createService(VALID_SECRET, 900_000L, 604_800_000L);
        String token = jwtService.generateAccessToken(sampleUser());

        String[] parts = token.split("\\.");
        String tampered = parts[0] + "." + parts[1] + ".assinatura_invalida_123";

        assertThatThrownBy(() -> jwtService.parseAndValidateAccessToken(tampered))
                .isInstanceOf(JwtException.class);
    }

    @Test
    @DisplayName("Deve rejeitar Access Token expirado")
    void shouldRejectExpiredAccessToken() {
        JwtService expiredJwtService = createService(VALID_SECRET, -5_000L, 604_800_000L);
        String expiredToken = expiredJwtService.generateAccessToken(sampleUser());

        assertThatThrownBy(() -> expiredJwtService.parseAndValidateAccessToken(expiredToken))
                .isInstanceOf(ExpiredJwtException.class);
    }

    @Test
    @DisplayName("Deve rejeitar Access Token assinado com outra chave secreta")
    void shouldRejectTokenSignedWithDifferentSecret() {
        JwtService issuerService = createService(VALID_SECRET, 900_000L, 604_800_000L);
        JwtService verifierService = createService(OTHER_SECRET, 900_000L, 604_800_000L);

        String token = issuerService.generateAccessToken(sampleUser());

        assertThatThrownBy(() -> verifierService.parseAndValidateAccessToken(token))
                .isInstanceOf(JwtException.class);
    }

    @Test
    @DisplayName("Deve recusar inicialização com chave secreta menor que 256 bits")
    void shouldRejectWeakSecretShorterThan256Bits() {
        assertThatThrownBy(() -> createService("curta-demais", 900_000L, 604_800_000L))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("256 bits");
    }

    @Test
    @DisplayName("Deve gerar Refresh Tokens opacos únicos e hash SHA-256 determinístico de 64 caracteres")
    void shouldGenerateUniqueOpaqueRefreshTokensAndDeterministicSha256Hash() {
        JwtService jwtService = createService(VALID_SECRET, 900_000L, 604_800_000L);

        String tokenA = jwtService.generateOpaqueRefreshToken();
        String tokenB = jwtService.generateOpaqueRefreshToken();

        assertThat(tokenA).isNotBlank().isNotEqualTo(tokenB);
        assertThat(tokenA).doesNotContain("+", "/", "=");

        String hash1 = jwtService.hashToken(tokenA);
        String hash2 = jwtService.hashToken(tokenA);
        String hashB = jwtService.hashToken(tokenB);

        assertThat(hash1).hasSize(64).matches("[0-9a-f]{64}");
        assertThat(hash1).isEqualTo(hash2);
        assertThat(hash1).isNotEqualTo(hashB);
    }
}
