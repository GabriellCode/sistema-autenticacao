package com.authsystem;

import com.authsystem.dto.CreateUserRequest;
import com.authsystem.dto.LoginRequest;
import com.authsystem.dto.LogoutRequest;
import com.authsystem.dto.RefreshTokenRequest;
import com.authsystem.dto.RegisterRequest;
import com.authsystem.dto.UpdateRoleRequest;
import com.authsystem.dto.VerifyLoginCodeRequest;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("Fluxo Completo de Autenticação JWT + Código Admin - Testes de Integração")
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

    private String loginAsAdmin() throws Exception {
        MvcResult result = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new LoginRequest("admin@authsystem.local", "Admin123!"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiresAdminCode").value(false))
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString())
                .get("accessToken").asText();
    }

    private String fetchPendingCodeAsAdmin(String adminToken, String challengeId) throws Exception {
        MvcResult codesRes = mockMvc.perform(get("/api/admin/login-codes")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode array = objectMapper.readTree(codesRes.getResponse().getContentAsString());
        for (JsonNode item : array) {
            if (challengeId.equals(item.get("id").asText())) {
                return item.get("code").asText();
            }
        }
        throw new AssertionError("Código pendente não encontrado no painel do admin para challengeId=" + challengeId);
    }

    private JsonNode verifyChallenge(String challengeId, String code) throws Exception {
        MvcResult verifyRes = mockMvc.perform(post("/api/auth/login/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("User-Agent", "JUnit-Test-Client/1.0")
                        .content(objectMapper.writeValueAsString(
                                new VerifyLoginCodeRequest(UUID.fromString(challengeId), code))))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(verifyRes.getResponse().getContentAsString());
    }

    private JsonNode registerAndAuthenticateWithAdminCode(String name, String email, String password) throws Exception {
        RegisterRequest req = new RegisterRequest(name, email, password);
        MvcResult result = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("User-Agent", "JUnit-Test-Client/1.0")
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.requiresAdminCode").value(true))
                .andExpect(jsonPath("$.challengeId").isNotEmpty())
                .andExpect(jsonPath("$.accessToken").doesNotExist())
                .andReturn();

        String challengeId = objectMapper.readTree(result.getResponse().getContentAsString())
                .get("challengeId").asText();
        String adminToken = loginAsAdmin();
        String code = fetchPendingCodeAsAdmin(adminToken, challengeId);
        return verifyChallenge(challengeId, code);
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
    @DisplayName("Admin deve autenticar diretamente sem precisar de código de aprovação")
    void shouldAllowAdminDirectLoginWithoutApprovalCode() throws Exception {
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new LoginRequest("admin@authsystem.local", "Admin123!"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiresAdminCode").value(false))
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andExpect(jsonPath("$.user.role").value("ROLE_ADMIN"));
    }

    @Test
    @DisplayName("Admin deve conseguir adicionar novos usuários e login de usuário comum deve exigir código entregue ao Admin")
    void shouldCreateUserByAdminAndRequireApprovalCodeOnNonAdminLogin() throws Exception {
        String adminToken = loginAsAdmin();
        String email = uniqueEmail("colaborador");

        // Admin adiciona novo usuário ROLE_USER
        mockMvc.perform(post("/api/admin/users")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new CreateUserRequest("João Colaborador", email, "SenhaForte9", Role.ROLE_USER))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.role").value("ROLE_USER"));

        // Usuário tenta logar -> 202 Accepted exigindo código do admin (sem token ainda)
        MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "SenhaForte9"))))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.requiresAdminCode").value(true))
                .andExpect(jsonPath("$.challengeId").isNotEmpty())
                .andExpect(jsonPath("$.accessToken").doesNotExist())
                .andReturn();

        String challengeId = objectMapper.readTree(loginResult.getResponse().getContentAsString())
                .get("challengeId").asText();

        // Admin consulta o código pendente no painel
        String approvalCode = fetchPendingCodeAsAdmin(adminToken, challengeId);
        assertThat(approvalCode).matches("\\d{6}");

        // Código incorreto falha com 401
        String wrongCode = approvalCode.equals("000000") ? "111111" : "000000";
        mockMvc.perform(post("/api/auth/login/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new VerifyLoginCodeRequest(UUID.fromString(challengeId), wrongCode))))
                .andExpect(status().isUnauthorized());

        // Código correto conclui o login e emite Access + Refresh Token
        JsonNode verified = verifyChallenge(challengeId, approvalCode);
        assertThat(verified.get("accessToken").asText()).isNotBlank();
        assertThat(verified.get("refreshToken").asText()).isNotBlank();

        // Reutilizar o mesmo código já usado falha com 401
        mockMvc.perform(post("/api/auth/login/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new VerifyLoginCodeRequest(UUID.fromString(challengeId), approvalCode))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Deve bloquear código após 5 tentativas incorretas e permitir revogação pelo Admin")
    void shouldLockCodeAfterMaxAttemptsAndAllowAdminRevocation() throws Exception {
        String adminToken = loginAsAdmin();
        String email = uniqueEmail("bloqueio");

        mockMvc.perform(post("/api/admin/users")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new CreateUserRequest("Pedro Teste", email, "SenhaForte5", Role.ROLE_USER))))
                .andExpect(status().isCreated());

        // Tentativa 1: exceder 5 erros bloqueia o código
        MvcResult login1 = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "SenhaForte5"))))
                .andExpect(status().isAccepted())
                .andReturn();
        String challenge1 = objectMapper.readTree(login1.getResponse().getContentAsString())
                .get("challengeId").asText();
        String realCode1 = fetchPendingCodeAsAdmin(adminToken, challenge1);
        String wrongCode1 = realCode1.equals("999999") ? "888888" : "999999";

        for (int i = 0; i < 5; i++) {
            mockMvc.perform(post("/api/auth/login/verify")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(
                                    new VerifyLoginCodeRequest(UUID.fromString(challenge1), wrongCode1))))
                    .andExpect(status().isUnauthorized());
        }

        // Mesmo enviando o código correto agora, deve estar bloqueado
        mockMvc.perform(post("/api/auth/login/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new VerifyLoginCodeRequest(UUID.fromString(challenge1), realCode1))))
                .andExpect(status().isUnauthorized());

        // Tentativa 2: Admin revoga código pendente manualmente
        MvcResult login2 = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "SenhaForte5"))))
                .andExpect(status().isAccepted())
                .andReturn();
        String challenge2 = objectMapper.readTree(login2.getResponse().getContentAsString())
                .get("challengeId").asText();
        String realCode2 = fetchPendingCodeAsAdmin(adminToken, challenge2);

        mockMvc.perform(delete("/api/admin/login-codes/" + challenge2)
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/auth/login/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new VerifyLoginCodeRequest(UUID.fromString(challenge2), realCode2))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Deve cadastrar usuário exigindo código do admin e bloquear e-mail duplicado com 409 Conflict")
    void shouldRegisterUserAndRejectDuplicateEmailCaseInsensitive() throws Exception {
        String email = uniqueEmail("maria");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new RegisterRequest("Maria Silva", email, "SenhaForte1"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.requiresAdminCode").value(true))
                .andExpect(jsonPath("$.challengeId").isNotEmpty())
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
    @DisplayName("Deve retornar 401 para senha incorreta ou usuário inexistente")
    void shouldRejectInvalidCredentials() throws Exception {
        String email = uniqueEmail("carlos");
        registerAndAuthenticateWithAdminCode("Carlos Pereira", email, "SenhaSegura9");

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
        JsonNode auth = registerAndAuthenticateWithAdminCode("Lucas Costa", email, "SenhaForte1");
        String accessToken1 = auth.get("accessToken").asText();
        String refreshToken1 = auth.get("refreshToken").asText();

        mockMvc.perform(get("/api/users/me")
                        .header("Authorization", "Bearer " + accessToken1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(email));

        MvcResult refreshResult = mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(refreshToken1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andReturn();

        JsonNode refreshJson = objectMapper.readTree(refreshResult.getResponse().getContentAsString());
        String accessToken2 = refreshJson.get("accessToken").asText();
        String refreshToken2 = refreshJson.get("refreshToken").asText();
        assertThat(refreshToken2).isNotEqualTo(refreshToken1);

        // Ataque de reutilização: revoga todos os refresh tokens E incrementa token_version (revogação imediata)
        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(refreshToken1))))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(refreshToken2))))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/users/me")
                        .header("Authorization", "Bearer " + accessToken2))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Deve revogar imediatamente o Access Token por jti no /logout e todos os dispositivos por token_version no /logout-all")
    void shouldManageMultipleSessionsWithLogoutAndLogoutAll() throws Exception {
        String email = uniqueEmail("sessoes");
        JsonNode device1 = registerAndAuthenticateWithAdminCode("Beatriz Lima", email, "SenhaForte2");
        String accessToken1 = device1.get("accessToken").asText();
        String refreshDevice1 = device1.get("refreshToken").asText();

        // Segundo login (dispositivo 2) passando pelo código do admin
        MvcResult login2 = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("User-Agent", "Mobile-App/2.0")
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "SenhaForte2"))))
                .andExpect(status().isAccepted())
                .andReturn();
        String challenge2 = objectMapper.readTree(login2.getResponse().getContentAsString())
                .get("challengeId").asText();
        String adminToken = loginAsAdmin();
        String code2 = fetchPendingCodeAsAdmin(adminToken, challenge2);
        JsonNode device2 = verifyChallenge(challenge2, code2);
        String accessToken2 = device2.get("accessToken").asText();
        String refreshDevice2 = device2.get("refreshToken").asText();

        mockMvc.perform(get("/api/users/sessions")
                        .header("Authorization", "Bearer " + accessToken1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));

        // Logout do dispositivo 1 enviando Bearer token -> revoga refreshDevice1 E jti de accessToken1 imediatamente
        mockMvc.perform(post("/api/auth/logout")
                        .header("Authorization", "Bearer " + accessToken1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LogoutRequest(refreshDevice1))))
                .andExpect(status().isOk());

        // accessToken1 já está revogado imediatamente (401), mas accessToken2 continua válido (200)
        mockMvc.perform(get("/api/users/me")
                        .header("Authorization", "Bearer " + accessToken1))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/users/sessions")
                        .header("Authorization", "Bearer " + accessToken2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));

        // Logout global encerra todas as sessões e incrementa token_version -> revoga accessToken2 imediatamente
        mockMvc.perform(post("/api/auth/logout-all")
                        .header("Authorization", "Bearer " + accessToken2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revokedSessions").value(1));

        mockMvc.perform(get("/api/users/me")
                        .header("Authorization", "Bearer " + accessToken2))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(refreshDevice2))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Deve rejeitar Refresh Token expirado e marcá-lo como revogado")
    void shouldRejectExpiredRefreshToken() throws Exception {
        String email = uniqueEmail("expirado");
        registerAndAuthenticateWithAdminCode("Diego Alves", email, "SenhaForte3");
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
    @DisplayName("Deve aplicar RBAC: bloquear ROLE_USER nas rotas admin (inclusive /login-codes) e permitir promoção")
    void shouldEnforceRbacAndAllowAdminRolePromotion() throws Exception {
        String email = uniqueEmail("rbac");
        JsonNode userAuth = registerAndAuthenticateWithAdminCode("Fernanda Rocha", email, "SenhaForte4");
        String userToken = userAuth.get("accessToken").asText();
        String userId = userAuth.get("user").get("id").asText();

        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", "Bearer " + userToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403));

        mockMvc.perform(get("/api/admin/login-codes")
                        .header("Authorization", "Bearer " + userToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/admin/users")
                        .header("Authorization", "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new CreateUserRequest("Bloqueado", uniqueEmail("blk"), "SenhaForte4", Role.ROLE_USER))))
                .andExpect(status().isForbidden());

        String adminToken = loginAsAdmin();

        mockMvc.perform(patch("/api/admin/users/" + userId + "/role")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new UpdateRoleRequest(Role.ROLE_ADMIN))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("ROLE_ADMIN"));

        // Promovida para ROLE_ADMIN: agora acessa /api/admin/users e faz login direto sem código
        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", "Bearer " + userToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "SenhaForte4"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiresAdminCode").value(false))
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }
}
