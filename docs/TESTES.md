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
Configuração de banco de testes: `backend/src/test/resources/application-test.yml` (H2 em modo `MODE=PostgreSQL` com Flyway habilitado).

| # | Caso de Teste | Endpoints Exercitados | Cenário e Comportamento Validado |
| --- | --- | --- | --- |
| 1 | `shouldReturnHealthStatusWithoutAuthentication` | `GET /api/health` | Rota pública acessível sem token retornando `200 OK` com `status: UP`. |
| 2 | `shouldRegisterUserAndRejectDuplicateEmailCaseInsensitive` | `POST /api/auth/register` | Cadastro cria usuário `ROLE_USER` (`201 Created`) e emite Access + Refresh Token. Nova tentativa com o mesmo e-mail em maiúsculas retorna `409 Conflict`. |
| 3 | `shouldRejectInvalidRegistrationPayloadWithFieldErrors` | `POST /api/auth/register` | Payload com nome curto, e-mail inválido e senha fraca retorna `400 Bad Request` com mapa `fieldErrors` para `name`, `email` e `password`. |
| 4 | `shouldLoginAndRejectInvalidCredentials` | `POST /api/auth/login` | Login válido retorna `200 OK` com par de tokens; senha incorreta e e-mail inexistente retornam `401 Unauthorized` sem vazar qual campo falhou. |
| 5 | `shouldRejectUnauthenticatedAndInvalidTokenRequests` | `GET /api/users/me` | Chamadas sem header `Authorization` ou com Bearer token malformado retornam `401 Unauthorized` em JSON padronizado (`SecurityErrorHandlers`). |
| 6 | `shouldRotateRefreshTokenAndDetectReuseAttack` | `POST /api/auth/register`, `GET /api/users/me`, `POST /api/auth/refresh` | Rotaciona `refreshToken1` -> `refreshToken2` (tokens distintos). Em seguida simula **ataque de reutilização (replay attack)** reenviando `refreshToken1`: o backend retorna `401` e **revoga imediatamente também `refreshToken2`**, comprovando que o `@Transactional(noRollbackFor = AuthException.class)` persiste a revogação global. |
| 7 | `shouldManageMultipleSessionsWithLogoutAndLogoutAll` | `POST /api/auth/login`, `GET /api/users/sessions`, `POST /api/auth/logout`, `POST /api/auth/logout-all`, `POST /api/auth/refresh` | Cria 2 sessões simultâneas, confirma `2` sessões ativas, encerra apenas 1 via `/logout` (restando `1`), e encerra o restante via `/logout-all`, invalidando o refresh token remanescente (`401`) e zerando `/sessions`. |
| 8 | `shouldRejectExpiredRefreshToken` | `POST /api/auth/refresh` | Persiste um Refresh Token já vencido no banco, chama `/refresh`, valida resposta `401 Unauthorized` e confirma que o registro foi marcado como `revoked = true`. |
| 9 | `shouldEnforceRbacAndAllowAdminRolePromotion` | `GET /api/admin/users`, `PATCH /api/admin/users/{id}/role`, `POST /api/auth/login` | `ROLE_USER` recebe `403 Forbidden` em ambas as rotas admin. O administrador inicial (`admin@authsystem.local`) lista usuários (`200 OK`) e promove o usuário para `ROLE_ADMIN`, que passa a ter acesso imediato (`200 OK`). |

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

---

## 5. Matriz de Cobertura de Segurança

| Requisito de Segurança | Coberto por |
| --- | --- |
| Assinatura forte (HS256, chave >= 256 bits) | `JwtServiceTest` |
| Detecção de token adulterado ou assinado por outra chave | `JwtServiceTest`, `AuthFlowIntegrationTest` |
| Expiração de Access Token e Refresh Token | `JwtServiceTest`, `AuthFlowIntegrationTest` |
| Armazenamento seguro de Refresh Token (apenas hash SHA-256) | `JwtServiceTest`, `AuthFlowIntegrationTest` |
| Rotação de Refresh Token + proteção contra replay attack | `AuthFlowIntegrationTest` |
| Revogação individual (`/logout`) e global (`/logout-all`) | `AuthFlowIntegrationTest` |
| Controle de acesso por papéis (`ROLE_USER` vs `ROLE_ADMIN`) | `AuthFlowIntegrationTest` |
| Validação de entrada e política de senha forte | `AuthFlowIntegrationTest`, `api.test.ts` |
| Renovação transparente de sessão no cliente | `api.test.ts` |
| Compatibilidade do schema SQL (Flyway + Hibernate validate) | `AuthFlowIntegrationTest` |
