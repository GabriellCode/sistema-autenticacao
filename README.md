# Sistema de Autenticação JWT (Spring Boot + PostgreSQL + Docker + React)

Sistema completo de autenticação e autorização com **JWT (Access Token)**, **Refresh Token com rotação e detecção de reutilização**, **RBAC (`ROLE_USER` / `ROLE_ADMIN`)**, **PostgreSQL via Docker**, migrações **Flyway** e interface web em **React + TypeScript**.

## Arquitetura

- **Backend (`backend/`)**: Java 21 + Spring Boot 3.3 + Spring Security 6 + Spring Data JPA + Flyway + JJWT 0.12.6
- **Banco de Dados (`docker-compose.yml`)**: PostgreSQL 16 (container Docker com volume persistente e healthcheck)
- **Frontend (`frontend/`)**: React 18 + TypeScript + Vite + renovação silenciosa de token em respostas `401`

### Fluxo de Segurança

1. **Senhas**: hash com `BCryptPasswordEncoder` (custo 12) e validação de complexidade (mínimo 8 caracteres, maiúscula, minúscula e número).
2. **Access Token (JWT)**: assinado com HMAC-SHA256 (`HS256`), curta duração (padrão 15 min), contendo `sub`, `email`, `name`, `role`, `tv` (versão do token), `jti`, `iat` e `exp`.
3. **Refresh Token (Opaco + SHA-256)**: gerado com 64 bytes aleatórios criptográficos (`SecureRandom`), armazenado no PostgreSQL apenas como hash SHA-256 (`refresh_tokens`).
4. **Rotação + Revogação Imediata (`jti` + `token_version`)**:
   - Cada chamada a `POST /api/auth/refresh` revoga o token anterior e emite um novo par. Se um refresh token já revogado for reutilizado, **todas as sessões ativas e todos os Access Tokens daquele usuário são invalidados imediatamente**.
   - No `POST /api/auth/logout`, o `jti` do Access Token atual entra imediatamente na tabela `revoked_access_tokens` (retornando `401` instantaneamente sem afetar outros dispositivos).
   - No `POST /api/auth/logout-all`, `users.token_version` é incrementado, invalidando imediatamente todos os Access Tokens em todos os dispositivos.
5. **Aprovação de Login por Código do Administrador**:
   - Administradores (`ROLE_ADMIN`) fazem login diretamente com e-mail e senha.
   - Qualquer outro usuário (`ROLE_USER`) recebe um desafio (`202 Accepted` com `challengeId`) e um **código único de 6 dígitos** (validade de 5 minutos, limite de 5 tentativas) exibido **exclusivamente no painel do administrador** (`GET /api/admin/login-codes`).
   - O usuário só recebe os tokens JWT após validar o código em `POST /api/auth/login/verify`.

## Endpoints da API

| Método | Rota | Acesso | Descrição |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Público | Healthcheck da API |
| `POST` | `/api/auth/register` | Público | Cria usuário (`ROLE_USER`) e gera desafio de código pendente no painel do admin |
| `POST` | `/api/auth/login` | Público | Autentica `ROLE_ADMIN` direto (`200`) ou gera código de 6 dígitos para `ROLE_USER` (`202`) |
| `POST` | `/api/auth/login/verify` | Público | Valida o código de 6 dígitos dado pelo admin e emite Access + Refresh Token |
| `POST` | `/api/auth/refresh` | Público | Rotaciona o Refresh Token e retorna novo par de tokens |
| `POST` | `/api/auth/logout` | Público | Revoga o Refresh Token informado |
| `POST` | `/api/auth/logout-all` | Autenticado | Revoga todas as sessões ativas do usuário autenticado |
| `GET` | `/api/users/me` | Autenticado | Dados do usuário logado |
| `GET` | `/api/users/sessions` | Autenticado | Lista sessões (refresh tokens) ativas do usuário |
| `GET` | `/api/admin/users` | `ROLE_ADMIN` | Lista todos os usuários cadastrados |
| `POST` | `/api/admin/users` | `ROLE_ADMIN` | Adiciona um novo usuário (`ROLE_USER` ou `ROLE_ADMIN`) |
| `PATCH` | `/api/admin/users/{id}/role` | `ROLE_ADMIN` | Altera a role de um usuário |
| `GET` | `/api/admin/login-codes` | `ROLE_ADMIN` | Lista os códigos de 6 dígitos pendentes de logins não-admin |
| `DELETE` | `/api/admin/login-codes/{id}` | `ROLE_ADMIN` | Revoga manualmente um código de aprovação pendente |

## Como Executar

### 0. Inicialização rápida no Windows (`iniciar.bat`)

Basta dar um duplo clique em `iniciar.bat` na raiz do projeto ou executar pelo terminal:

```bat
iniciar.bat
```

O script automatiza:
- criação do `.env` a partir de `.env.example` (se ainda não existir);
- inicialização do PostgreSQL via `docker compose up -d postgres` com verificação de saúde (ou opção de iniciar com o perfil `h2` em memória caso o Docker não esteja rodando — também disponível diretamente via `iniciar.bat --h2`);
- instalação automática das dependências do frontend (`npm install`), se necessário;
- abertura do **Backend** (`http://localhost:8085`) e do **Frontend** (`http://localhost:5173`) em janelas separadas e abertura automática do navegador assim que os serviços ficam prontos.

### 1. Subir PostgreSQL com Docker (recomendado)

```bash
cp .env.example .env
docker compose up -d
```

Em seguida, rode o backend e o frontend localmente:

```bash
# Terminal 1 — Backend Spring Boot (porta 8085)
cd backend
mvn spring-boot:run

# Terminal 2 — Frontend React + Vite (porta 5173)
cd frontend
npm install
npm run dev
```

Acesse: `http://localhost:5173`

### 2. Subir a stack inteira via Docker (PostgreSQL + Backend + Frontend)

```bash
docker compose --profile full up --build
```

Acesse: `http://localhost:3000`

### 3. Modo local rápido sem Docker (perfil H2 compatível com PostgreSQL)

Caso ainda não tenha o Docker instalado na máquina, é possível testar imediatamente com o perfil `h2`:

```bash
cd backend
mvn spring-boot:run -Dspring-boot.run.profiles=h2
```

### Conta Administrador Inicial (ambiente de desenvolvimento)

- **E-mail**: `admin@authsystem.local`
- **Senha**: `Admin123!`

> Altere `JWT_SECRET`, `POSTGRES_PASSWORD` e `APP_ADMIN_PASSWORD` (ou defina `APP_SEED_ADMIN=false`) antes de publicar em produção.

## Testes Automatizados

A documentação completa com a estratégia, tabela de casos de teste e matriz de segurança está em [docs/TESTES.md](docs/TESTES.md).

```bash
# Backend (JUnit 5 + Spring Boot MockMvc + Flyway)
cd backend
mvn test

# Frontend (Vitest)
cd frontend
npm test
```
