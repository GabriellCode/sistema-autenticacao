package com.authsystem;

import com.authsystem.dto.LoginRequest;
import com.authsystem.dto.LogoutRequest;
import com.authsystem.dto.RefreshTokenRequest;
import com.authsystem.dto.RegisterRequest;
import com.authsystem.dto.UpdateRoleRequest;
import com.authsystem.model.RefreshToken;
import com.authsystem.model.Role;
import com.authsystem.model.User;
import com.authsystem.repository.RefreshTokenRepository;
import com.authsystem.repository.UserRepository;
import com.authsystem.security.JwtService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Fluxo Completo de Autenticação JWT - Testes de Integração")
class AuthFlowIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private JwtService jwtService;

    private String uniqueEmail(String prefix) {
        return prefix + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    private JsonNode registerUser(String name, String email, String password) throws Exception {
        RegisterRequest req = new RegisterRequest(name, email, password);
        MvcResult result = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("User-Agent", "JUnit-Test-Client/1.0")
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    @Test
    @DisplayName("Deve responder 200 UP no endpoint público /api/health")
    void shouldReturnHealthStatusWithoutAuthentication() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.service").value("jwt-auth-backend"));
    }

    @Test
    @DisplayName("Deve cadastrar usuário e bloquear e-mail duplicado (case-insensitive) com 409 Conflict")
    void shouldRegisterUserAndRejectDuplicateEmailCaseInsensitive() throws Exception {
        String email = uniqueEmail("maria");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new RegisterRequest("Maria Silva", email, "SenhaForte1"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andExpect(jsonPath("$.user.email").value(email))
                .andExpect(jsonPath("$.user.role").value("ROLE_USER"));

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new RegisterRequest("Maria Outra", email.toUpperCase(), "SenhaForte1"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));
    }

    @Test
    @DisplayName("Deve rejeitar cadastro inválido retornando 400 Bad Request com fieldErrors")
    void shouldRejectInvalidRegistrationPayloadWithFieldErrors() throws Exception {
        RegisterRequest weakReq = new RegisterRequest("A", "email-invalido", "123");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(weakReq)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.fieldErrors.name").exists())
                .andExpect(jsonPath("$.fieldErrors.email").exists())
                .andExpect(jsonPath("$.fieldErrors.password").exists());
    }

    @Test
    @DisplayName("Deve autenticar no login válido e retornar 401 para senha incorreta ou usuário inexistente")
    void shouldLoginAndRejectInvalidCredentials() throws Exception {
        String email = uniqueEmail("carlos");
        registerUser("Carlos Pereira", email, "SenhaSegura9");

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "SenhaSegura9"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andExpect(jsonPath("$.user.email").value(email));

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "SenhaErrada9"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new LoginRequest("naoexiste@example.com", "SenhaSegura9"))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Deve bloquear acesso a /api/users/me sem token ou com Bearer token inválido")
    void shouldRejectUnauthenticatedAndInvalidTokenRequests() throws Exception {
        mockMvc.perform(get("/api/users/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));

        mockMvc.perform(get("/api/users/me")
                        .header("Authorization", "Bearer token.invalido.aqui"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));
    }

    @Test
    @DisplayName("Deve rotacionar Refresh Token e revogar todas as sessões ao detectar reutilização (replay attack)")
    void shouldRotateRefreshTokenAndDetectReuseAttack() throws Exception {
        String email = uniqueEmail("rotacao");
        JsonNode registered = registerUser("Lucas Costa", email, "SenhaForte1");
        String accessToken1 = registered.get("accessToken").asText();
        String refreshToken1 = registered.get("refreshToken").asText();

        // Acesso autenticado funciona com Access Token
        mockMvc.perform(get("/api/users/me")
                        .header("Authorization", "Bearer " + accessToken1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(email));

        // Rotação válida gera novo par
        MvcResult refreshResult = mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(refreshToken1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andReturn();

        String refreshToken2 = objectMapper.readTree(refreshResult.getResponse().getContentAsString())
                .get("refreshToken").asText();
        assertThat(refreshToken2).isNotEqualTo(refreshToken1);

        // Ataque de reutilização: reenviar refreshToken1 falha e revoga refreshToken2
        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(refreshToken1))))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(refreshToken2))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Deve revogar sessão única no /logout e todas as sessões no /logout-all")
    void shouldManageMultipleSessionsWithLogoutAndLogoutAll() throws Exception {
        String email = uniqueEmail("sessoes");
        JsonNode device1 = registerUser("Beatriz Lima", email, "SenhaForte2");
        String accessToken = device1.get("accessToken").asText();
        String refreshDevice1 = device1.get("refreshToken").asText();

        // Segundo login (dispositivo 2)
        MvcResult login2 = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("User-Agent", "Mobile-App/2.0")
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "SenhaForte2"))))
                .andExpect(status().isOk())
                .andReturn();
        String refreshDevice2 = objectMapper.readTree(login2.getResponse().getContentAsString())
                .get("refreshToken").asText();

        // Deve listar 2 sessões ativas
        mockMvc.perform(get("/api/users/sessions")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));

        // Logout apenas do dispositivo 1
        mockMvc.perform(post("/api/auth/logout")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LogoutRequest(refreshDevice1))))
                .andExpect(status().isOk());

        // Resta 1 sessão ativa (dispositivo 2)
        mockMvc.perform(get("/api/users/sessions")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));

        // Logout global encerra todas as sessões restantes
        mockMvc.perform(post("/api/auth/logout-all")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revokedSessions").value(1));

        // Dispositivo 2 agora está revogado
        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(refreshDevice2))))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/users/sessions")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    @DisplayName("Deve rejeitar Refresh Token expirado e marcá-lo como revogado")
    void shouldRejectExpiredRefreshToken() throws Exception {
        String email = uniqueEmail("expirado");
        registerUser("Diego Alves", email, "SenhaForte3");
        User user = userRepository.findByEmailIgnoreCase(email).orElseThrow();

        String rawExpired = jwtService.generateOpaqueRefreshToken();
        String expiredHash = jwtService.hashToken(rawExpired);
        RefreshToken expiredEntity = new RefreshToken(
                user,
                expiredHash,
                Instant.now().minusSeconds(60),
                "Expired-Client",
                "127.0.0.1"
        );
        refreshTokenRepository.save(expiredEntity);

        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(rawExpired))))
                .andExpect(status().isUnauthorized());

        RefreshToken reloaded = refreshTokenRepository.findByTokenHashWithUser(expiredHash).orElseThrow();
        assertThat(reloaded.isRevoked()).isTrue();
    }

    @Test
    @DisplayName("Deve aplicar RBAC: bloquear ROLE_USER com 403 e permitir promoção via ROLE_ADMIN")
    void shouldEnforceRbacAndAllowAdminRolePromotion() throws Exception {
        String email = uniqueEmail("rbac");
        JsonNode userAuth = registerUser("Fernanda Rocha", email, "SenhaForte4");
        String userToken = userAuth.get("accessToken").asText();
        String userId = userAuth.get("user").get("id").asText();

        // ROLE_USER recebe 403 Forbidden nas rotas administrativas
        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", "Bearer " + userToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403));

        mockMvc.perform(patch("/api/admin/users/" + userId + "/role")
                        .header("Authorization", "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new UpdateRoleRequest(Role.ROLE_ADMIN))))
                .andExpect(status().isForbidden());

        // Login com o ADMIN inicial
        MvcResult adminLogin = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new LoginRequest("admin@authsystem.local", "Admin123!"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.role").value("ROLE_ADMIN"))
                .andReturn();
        String adminToken = objectMapper.readTree(adminLogin.getResponse().getContentAsString())
                .get("accessToken").asText();

        // Admin lista usuários e promove Fernanda para ROLE_ADMIN
        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray());

        mockMvc.perform(patch("/api/admin/users/" + userId + "/role")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new UpdateRoleRequest(Role.ROLE_ADMIN))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("ROLE_ADMIN"));

        // Como JwtAuthenticationFilter consulta a role atual no banco, Fernanda já acessa /api/admin/users
        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", "Bearer " + userToken))
                .andExpect(status().isOk());
    }
}
