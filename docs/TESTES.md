# Documentação de Testes — AuthVault (JWT + PostgreSQL)

Este documento descreve a estratégia de testes automatizados, cada suíte implementada no **backend** e no **frontend**, os cenários de segurança validados e como executar todos os testes localmente.

---

## 1. Estratégia de Testes

Os testes foram organizados em três camadas complementares:

1. **Testes Unitários de Criptografia e JWT (Backend — JUnit 5)**
   Validam a geração, assinatura HMAC-SHA256, expiração, isolamento de chave secreta, resistência a adulteração e geração/hash SHA-256 de Refresh Tokens de forma isolada, sem subir o contexto Spring.
2. **Testes de Integração End-to-End da API (Backend — Spring Boot Test + MockMvc + Flyway + H2 modo PostgreSQL)**
   Sobem toda a cadeia do Spring Security (`JwtAuthenticationFilter`, `SecurityFilterChain`, `@PreAuthorize`, `GlobalExceptionHandler`), executam as migrações Flyway (`V1__create_auth_tables.sql`) com validação estrita do Hibernate (`ddl-auto: validate`) e exercitam todos os fluxos HTTP reais.
3. **Testes Unitários do Cliente HTTP e Sessão (Frontend — Vitest)**
   Validam a decodificação JWT com UTF-8, o armazenamento de tokens, o envio automático do header `Authorization: Bearer`, a **renovação silenciosa automática em respostas `401`** e o tratamento de erros estruturados (`fieldErrors`).

---

## 2. Como Executar os Testes

### Backend (Java / Maven)

```powershell
cd backend
mvn test
```

Para executar uma classe específica:

```powershell
# Apenas testes unitários de JWT
mvn test -Dtest=JwtServiceTest

# Apenas testes de integração da API
mvn test -Dtest=AuthFlowIntegrationTest
```

### Frontend (TypeScript / Vitest)

```powershell
cd frontend
npm.cmd test
```

> Em sistemas onde `npm` está habilitado normalmente no terminal (bash/cmd), utilize `npm test`.

---

## 3. Detalhamento dos Testes do Backend

### 3.1. `JwtServiceTest` (Testes Unitários)

Arquivo: `backend/src/test/java/com/authsystem/security/JwtServiceTest.java`

| # | Caso de Teste | O que valida | Resultado Esperado |
| --- | --- | --- | --- |
| 1 | `shouldGenerateValidAccessTokenWithExpectedClaims` | Emissão e leitura do Access Token JWT (HS256) | Claims `sub`, `email`, `name`, `role`, `jti`, `iat` e `exp` presentes e coerentes |
| 2 | `shouldRejectTamperedAccessToken` | Integridade da assinatura contra adulteração do token | Lança `JwtException` |
| 3 | `shouldRejectExpiredAccessToken` | Validação temporal (`exp`) de token já vencido | Lança `ExpiredJwtException` |
| 4 | `shouldRejectTokenSignedWithDifferentSecret` | Isolamento criptográfico entre segredos distintos | Lança `JwtException` ao validar token de outro segredo |
| 5 | `shouldRejectWeakSecretShorterThan256Bits` | Bloqueio na inicialização se `JWT_SECRET` tiver menos de 256 bits (32 bytes) | Lança `IllegalStateException` |
| 6 | `shouldGenerateUniqueOpaqueRefreshTokensAndDeterministicSha256Hash` | Entropia e formato URL-safe do Refresh Token opaco + hash SHA-256 | Tokens distintos sem `+`, `/` ou `=`; hash hex determinístico com 64 caracteres |

---

### 3.2. `AuthFlowIntegrationTest` (Testes de Integração)

Arquivo: `backend/src/test/java/com/authsystem/AuthFlowIntegrationTest.java`  
Configuração de banco de testes: `backend/src/test/resources/application-test.yml` (H2 em modo `MODE=PostgreSQL` com Flyway `V1` + `V2` habilitado).

| # | Caso de Teste | Endpoints Exercitados | Cenário e Comportamento Validado |
| --- | --- | --- | --- |
| 1 | `shouldReturnHealthStatusWithoutAuthentication` | `GET /api/health` | Rota pública acessível sem token retornando `200 OK` com `status: UP`. |
| 2 | `shouldAllowAdminDirectLoginWithoutApprovalCode` | `POST /api/auth/login` | Administrador (`ROLE_ADMIN`) autentica direto (`200 OK`, `requiresAdminCode: false`) sem exigir código de aprovação. |
| 3 | `shouldCreateUserByAdminAndRequireApprovalCodeOnNonAdminLogin` | `POST /api/admin/users`, `POST /api/auth/login`, `GET /api/admin/login-codes`, `POST /api/auth/login/verify` | Admin adiciona novo `ROLE_USER` (`201`). Login desse usuário retorna `202 Accepted` sem tokens; admin consulta o código de 6 dígitos; código incorreto falha (`401`), código correto emite JWT (`200`) e reuso do código já utilizado falha (`401`). |
| 4 | `shouldLockCodeAfterMaxAttemptsAndAllowAdminRevocation` | `POST /api/auth/login`, `POST /api/auth/login/verify`, `DELETE /api/admin/login-codes/{id}` | Após 5 tentativas incorretas o código é bloqueado automaticamente contra força bruta (mesmo o código real passa a retornar `401`). Também valida revogação manual pelo administrador. |
| 5 | `shouldRegisterUserAndRejectDuplicateEmailCaseInsensitive` | `POST /api/auth/register` | Cadastro cria `ROLE_USER` (`201 Created`) exigindo código do admin (`requiresAdminCode: true`). E-mail duplicado em maiúsculas retorna `409 Conflict`. |
| 6 | `shouldRejectInvalidRegistrationPayloadWithFieldErrors` | `POST /api/auth/register` | Payload com nome curto, e-mail inválido e senha fraca retorna `400 Bad Request` com `fieldErrors` para `name`, `email` e `password`. |
| 7 | `shouldRejectInvalidCredentials` | `POST /api/auth/login` | Senha incorreta e e-mail inexistente retornam `401 Unauthorized` sem vazar qual campo falhou. |
| 8 | `shouldRejectUnauthenticatedAndInvalidTokenRequests` | `GET /api/users/me` | Chamadas sem `Authorization` ou com Bearer token malformado retornam `401 Unauthorized` em JSON padronizado. |
| 9 | `shouldRotateRefreshTokenAndDetectReuseAttack` | `POST /api/auth/refresh`, `GET /api/users/me` | Rotaciona `refreshToken1` -> `refreshToken2`. Ao simular **replay attack** reenviando `refreshToken1`, retorna `401`, revoga `refreshToken2` e **invalida imediatamente `accessToken2`** via incremento de `token_version`. |
| 10 | `shouldManageMultipleSessionsWithLogoutAndLogoutAll` | `GET /api/users/sessions`, `POST /api/auth/logout`, `POST /api/auth/logout-all`, `GET /api/users/me` | Cria 2 sessões; `/logout` no dispositivo 1 revoga imediatamente `accessToken1` por `jti` (`401`) mantendo dispositivo 2 ativo (`200`); `/logout-all` incrementa `token_version` e invalida imediatamente `accessToken2` (`401`) e `refreshDevice2` (`401`). |
| 11 | `shouldRejectExpiredRefreshToken` | `POST /api/auth/refresh` | Refresh Token já expirado retorna `401 Unauthorized` e é marcado como `revoked = true`. |
| 12 | `shouldEnforceRbacAndAllowAdminRolePromotion` | `GET /api/admin/users`, `POST /api/admin/users`, `GET /api/admin/login-codes`, `PATCH /api/admin/users/{id}/role` | `ROLE_USER` recebe `403 Forbidden` em todas as rotas administrativas (incluindo `/login-codes` e criação de usuário). Após promoção para `ROLE_ADMIN`, acessa as rotas admin e faz login direto sem código. |

---

## 4. Detalhamento dos Testes do Frontend

### 4.1. `api.test.ts` (Testes Unitários — Vitest)

Arquivo: `frontend/src/services/api.test.ts`

| # | Caso de Teste | O que valida |
| --- | --- | --- |
| 1 | Decodificação JWT com UTF-8 | `decodeJwt` decodifica Base64URL preservando acentuação (`João Conceição`) no header e payload. |
| 2 | Rejeição de JWT malformado | `decodeJwt` retorna `null` sem lançar exceções para strings inválidas. |
| 3 | Persistência no `tokenStorage` | Salva, lê e limpa Access e Refresh Tokens no `localStorage`. |
| 4 | Header `Authorization: Bearer` | Requisições autenticadas (`authApi.getMe`) anexam automaticamente o Access Token atual. |
| 5 | Renovação silenciosa em `401` | Quando uma rota protegida retorna `401`, o cliente chama `POST /api/auth/refresh`, atualiza os tokens no storage, aciona `onTokensUpdated` e repete a requisição original com o novo token. |
| 6 | Expiração definitiva da sessão | Quando o próprio `/api/auth/refresh` falha com `401`, limpa o storage, dispara `onSessionExpired` e rejeita com `HttpError`. |
| 7 | Parse de `fieldErrors` | Respostas `400 Bad Request` do Spring Boot são convertidas em `HttpError` preservando `status` e `fieldErrors` por campo. |
| 8 | Fluxo de código de aprovação no login | `authApi.login` trata resposta `202` (`requiresAdminCode: true`) e `authApi.verifyLoginCode` conclui a autenticação recebendo os tokens. |
| 9 | Rotas administrativas (`createUserByAdmin` e `listPendingLoginCodes`) | Envia `Authorization: Bearer` e processa criação de usuário e lista de códigos pendentes. |
| 10 | Bearer token no `/auth/logout` | Envia `Authorization: Bearer` no logout para revogação imediata do `jti` no backend. |

---

## 5. Matriz de Cobertura de Segurança

| Requisito de Segurança | Coberto por |
| --- | --- |
| Assinatura forte (HS256, chave >= 256 bits) | `JwtServiceTest` |
| Detecção de token adulterado ou assinado por outra chave | `JwtServiceTest`, `AuthFlowIntegrationTest` |
| Expiração de Access Token e Refresh Token | `JwtServiceTest`, `AuthFlowIntegrationTest` |
| Armazenamento seguro de Refresh Token (apenas hash SHA-256) | `JwtServiceTest`, `AuthFlowIntegrationTest` |
| Rotação de Refresh Token + proteção contra replay attack | `AuthFlowIntegrationTest` |
| Revogação imediata de Access Token por `jti` (`/logout`) e `token_version` (`/logout-all` e replay attack) | `JwtServiceTest`, `AuthFlowIntegrationTest`, `api.test.ts` |
| Aprovação de login não-admin via código de 6 dígitos entregue ao admin | `AuthFlowIntegrationTest`, `api.test.ts` |
| Proteção contra força bruta (bloqueio após 5 tentativas) e revogação de código | `AuthFlowIntegrationTest` |
| Revogação individual (`/logout`) e global (`/logout-all`) | `AuthFlowIntegrationTest` |
| Controle de acesso por papéis (`ROLE_USER` vs `ROLE_ADMIN`) | `AuthFlowIntegrationTest` |
| Validação de entrada e política de senha forte | `AuthFlowIntegrationTest`, `api.test.ts` |
| Renovação transparente de sessão no cliente | `api.test.ts` |
| Compatibilidade do schema SQL (Flyway `V1` + `V2` + `V3` + Hibernate validate) | `AuthFlowIntegrationTest` |
