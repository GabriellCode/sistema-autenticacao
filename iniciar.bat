@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
cd /d "%ROOT_DIR%"

title AuthVault - Inicializador

echo ============================================================
echo   AuthVault - Sistema de Autenticacao JWT + PostgreSQL
echo ============================================================
echo.

where mvn >nul 2>&1
if errorlevel 1 (
    echo [ERRO] Maven ^(mvn^) nao encontrado no PATH.
    echo Instale o Apache Maven e tente novamente.
    pause
    exit /b 1
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo [ERRO] Node.js / npm nao encontrado no PATH.
    echo Instale o Node.js LTS e tente novamente.
    pause
    exit /b 1
)

if not exist "%ROOT_DIR%\.env" (
    if exist "%ROOT_DIR%\.env.example" (
        echo [INFO] Criando arquivo .env a partir de .env.example...
        copy /y "%ROOT_DIR%\.env.example" "%ROOT_DIR%\.env" >nul
    )
)

set "BACKEND_PROFILE="
if /i "%~1"=="--h2" (
    set "BACKEND_PROFILE=-Dspring-boot.run.profiles=h2"
    goto :start_services
)

where docker >nul 2>&1
if errorlevel 1 (
    echo [AVISO] Docker nao foi encontrado no PATH.
    goto :docker_fallback
)

docker info >nul 2>&1
if errorlevel 1 (
    echo [AVISO] Docker esta instalado, mas o Docker Desktop nao esta em execucao.
    goto :docker_fallback
)

echo [1/3] Subindo PostgreSQL via Docker Compose...
docker compose up -d postgres
if errorlevel 1 (
    echo [ERRO] Falha ao iniciar o container do PostgreSQL.
    pause
    exit /b 1
)

echo [INFO] Aguardando PostgreSQL ficar pronto...
set /a TRIES=0
:wait_pg
set /a TRIES+=1
docker compose exec -T postgres sh -c "pg_isready -U $POSTGRES_USER -d $POSTGRES_DB" >nul 2>&1
if not errorlevel 1 (
    echo [OK] PostgreSQL pronto!
    goto :start_services
)
if %TRIES% GEQ 20 (
    echo [AVISO] Tempo de espera excedido; tentando iniciar o backend mesmo assim...
    goto :start_services
)
timeout /t 2 /nobreak >nul
goto :wait_pg

:docker_fallback
echo.
echo Escolha como deseja continuar:
echo   [1] Iniciar agora com perfil H2 em memoria ^(compativel com PostgreSQL, sem Docker^)
echo   [2] Cancelar ^(para abrir/instalar o Docker Desktop primeiro^)
echo.
choice /c 12 /n /m "Opcao (1 ou 2): "
if errorlevel 2 (
    echo Execucao cancelada.
    exit /b 0
)
set "BACKEND_PROFILE=-Dspring-boot.run.profiles=h2"
echo [INFO] Usando perfil H2 em memoria.

:start_services
echo.
if not exist "%ROOT_DIR%\frontend\node_modules" (
    echo [INFO] Instalando dependencias do frontend ^(npm install^)...
    pushd "%ROOT_DIR%\frontend"
    call npm.cmd install
    if errorlevel 1 (
        popd
        echo [ERRO] Falha ao instalar dependencias do frontend.
        pause
        exit /b 1
    )
    popd
)

echo [2/3] Iniciando Backend Spring Boot ^(http://localhost:8085^)...
start "AuthVault - Backend (Spring Boot)" /D "%ROOT_DIR%\backend" cmd /k mvn spring-boot:run %BACKEND_PROFILE%

echo [3/3] Iniciando Frontend React + Vite ^(http://localhost:5173^)...
start "AuthVault - Frontend (Vite)" /D "%ROOT_DIR%\frontend" cmd /k npm.cmd run dev

echo.
echo ============================================================
echo   Aplicacao iniciada em duas janelas separadas!
echo.
echo   Frontend : http://localhost:5173
echo   API      : http://localhost:8085/api/health
echo   Admin    : admin@authsystem.local / Admin123!
echo ============================================================
echo.
pause
endlocal
