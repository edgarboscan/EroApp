Para llevar AUREO ERP a otra computadora Windows sin usar Docker, la forma más limpia y segura es copiar únicamente los archivos necesarios (sin node_modules ni .git), instalar dependencias en la otra PC y levantar MySQL 8 + API (Node/PM2) + Frontend (Nginx).

Parte 1: Qué preparar y copiar desde ESTA PC (Programación)
Compila la aplicación aquí primero (para verificar que todo compila sin errores):
powershell
pnpm build
Exporta tu base de datos MySQL (incluyendo tablas, datos, vistas y los triggers de auditoría):
powershell
mysqldump -u erp_admin -p --routines --triggers --events ero_erp_db > respaldo_ero_erp.sql
Copia a un pendrive o carpeta compartida lo siguiente (NO copies node_modules ni .git porque pesan demasiado y pueden dar errores de rutas/enlaces simbólicos):
package.json, pnpm-lock.yaml, pnpm-workspace.yaml
.env (o créalo nuevo en la otra PC tomando como base .env.example)
Carpeta packages/shared/ (completa, incluyendo dist/)
Carpeta apps/api/ (completa, incluyendo dist/ y storage/ si ya tienes archivos/imágenes subidas)
Carpeta apps/web/ (completa, incluyendo dist/)
El archivo respaldo_ero_erp.sql

(Ejemplo de ruta destino en la otra PC: C:\AureoERP\)

Parte 2: Qué instalar en la OTRA PC (Servidor)

Instala estos 4 programas en la computadora destino:

Node.js LTS (v20 o superior) → nodejs.org
pnpm (en PowerShell después de instalar Node):
powershell
npm install -g pnpm pm2
(PM2 mantendrá el backend corriendo en segundo plano).
MySQL Server 8.0 (Community Edition) → durante la instalación anota la contraseña de root.
Nginx para Windows → descarga la versión estable de nginx.org y descomprímela en C:\nginx.
Parte 3: Qué configurar en la OTRA PC (Paso a paso)
Paso 1: Configurar MySQL 8 e importar la base de datos

Abre MySQL Command Line Client (o MySQL Workbench) como root y ejecuta:

sql
CREATE DATABASE IF NOT EXISTS ero_erp_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'erp_admin'@'localhost' IDENTIFIED BY 'SecurePassword_2026!';
CREATE USER IF NOT EXISTS 'erp_admin'@'127.0.0.1' IDENTIFIED BY 'SecurePassword_2026!';
GRANT ALL PRIVILEGES ON ero_erp_db.* TO 'erp_admin'@'localhost';
GRANT ALL PRIVILEGES ON ero_erp_db.* TO 'erp_admin'@'127.0.0.1';
SET GLOBAL log_bin_trust_function_creators = 1;
FLUSH PRIVILEGES;

(El log_bin_trust_function_creators = 1 permite importar los triggers de auditoría sin errores de permisos).

Luego importa el respaldo desde PowerShell:

powershell
mysql -u erp_admin -p ero_erp_db < C:\AureoERP\respaldo_ero_erp.sql
Paso 2: Configurar el archivo .env en C:\AureoERP\.env

Asegúrate de ajustar estas variables para producción:

env
PORT=3000
NODE_ENV=production
API_URL=http://localhost:3000
CORS_ORIGIN=\*
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=erp_admin
DB_PASSWORD=SecurePassword_2026!
DB_NAME=ero_erp_db
DB_CONNECTION_LIMIT=20

# Si usas JWT_SECRET / claves JWT, mantén las mismas de tu .env original

(Si prefieres restringir CORS_ORIGIN, coloca la IP local del servidor, ej: http://192.168.1.50, o déjalo en \* si accederán varias PCs en la red local).

Paso 3: Instalar dependencias y compilar en C:\AureoERP

Abre PowerShell en C:\AureoERP y ejecuta:

powershell
pnpm install
pnpm build

(Necesario para que módulos nativos como argon2 queden compilados para el procesador/Windows de esa PC).

Paso 4: Levantar el Backend (API) con PM2

En C:\AureoERP ejecuta:

powershell
pm2 start apps/api/dist/index.js --name aureo-api --cwd C:\AureoERP\apps\api
pm2 save

Verifica que respondió bien abriendo http://localhost:3000/health (o revisando pm2 logs aureo-api).

Si da error, Lo siguiente:
cd C:\AureoERP
pm2 delete aureo-api
Remove-Item -Recurse -Force node_modules, apps\api\node_modules, apps\web\node_modules, packages\shared\node_modules -ErrorAction SilentlyContinue
pnpm install
pnpm build
pm2 start C:\AureoERP\apps\api\dist\index.js --name aureo-api --cwd C:\AureoERP\apps\api
pm2 save
Luego verifica con:
pm2 logs aureo-api --lines 20

Paso 5: Configurar Nginx para servir el Frontend y conectar /api/

Edita C:\nginx\conf\nginx.conf y reemplaza el bloque server { ... } dentro de http { ... } por:

nginx
server {
listen 80;
server*name *;
root C:/AureoERP/apps/web/dist;
index index.html; # Frontend React (SPA)
location / {
try_files $uri $uri/ /index.html;
} # Backend API Hono
location /api/ {
proxy_pass http://127.0.0.1:3000/api/;
proxy_http_version 1.1;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection 'upgrade';
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
}

Luego inicia Nginx desde PowerShell en C:\nginx:

powershell
.\nginx.exe

(Si luego cambias nginx.conf, recárgalo con .\nginx.exe -s reload).

Paso 6: Firewall de Windows (para que entren otras PCs de la oficina)
Abre Windows Defender Firewall con seguridad avanzada → Reglas de entrada → Nueva regla → Puerto → TCP → Puerto 80 → Permitir la conexión.
Consulta la IP de esa PC con ipconfig (por ejemplo 192.168.1.50).
En esa PC entra con http://localhost y desde cualquier otra PC de la red entra con http://192.168.1.50.
Paso 7: Activar la Licencia para la nueva PC (¡Muy Importante!)

El sistema vincula la licencia al Hardware Fingerprint del servidor donde corre la API:

Al iniciar sesión en la nueva PC, ve a Configuración → Licenciamiento.
Copia el nuevo Hardware Fingerprint que aparece en pantalla.
Emite un paquete de licencia firmado (ERO-PKG...) para ese nuevo Hardware Fingerprint (desde tu módulo de Licenciamiento como Super Administrador) y actívalo en esa PC.
Bonus: Arranque automático si se reinicia la otra PC
MySQL: ya queda configurado como servicio automático de Windows al instalarlo.
API + Nginx: puedes crear una tarea básica en el Programador de tareas de Windows al iniciar sesión/sistema que ejecute:
pm2 resurrect
C:\nginx\nginx.exe (iniciando en C:\nginx).
