# Cauce PY

Panel independiente para consultar los ríos y el clima de Paraguay. El mapa permite elegir estaciones, comparar el nivel con su historial y ver las estimaciones oficiales del río Paraguay para cinco puertos. También se pueden consultar las lluvias, los avisos meteorológicos y los teléfonos de emergencia.

**Para decisiones de emergencia, consultá a las autoridades.** El nivel de una estación no permite determinar si una vivienda se va a inundar. El sitio no recibe pedidos de rescate.

## Publicar con una dirección incluida

[![Desplegar en DigitalOcean](https://www.deploytodo.com/do-btn-blue.svg)](https://cloud.digitalocean.com/apps/new?repo=https://github.com/cacostama/CausePy/tree/main)

1. Abrí el botón o [configurá la aplicación](https://cloud.digitalocean.com/apps/new?repo=https://github.com/cacostama/CausePy/tree/main) en tu cuenta de DigitalOcean.
2. Revisá el costo antes de confirmar. La plantilla propone un solo servicio web de 512 MiB, sin base de datos, con el puerto interno 3000 y la rama `main`. Mantené una instancia activa para que las consultas continúen sin visitas.
3. Tras el despliegue, abrí la URL HTTPS asignada, que termina en `.ondigitalocean.app`. Revisá la página y la ruta `/healthz` antes de compartir el enlace.
4. Si ya tenés un dominio, podés [vincular un subdominio](https://docs.digitalocean.com/products/app-platform/how-to/manage-domains/) más adelante.

Esta opción usa almacenamiento local temporal. Si la plataforma reemplaza el contenedor, el servidor vuelve a consultar las fuentes. Para conservar la última copia al desplegar otra versión, usá la opción con VPS y volumen persistente.

## Publicar en un VPS con dominio propio

Usá un VPS Linux con IP pública, Git, [Docker Engine y Compose](https://docs.docker.com/engine/install/ubuntu/). Un servidor con 1 GB de RAM es un punto de partida para tráfico bajo. Revisá el uso de memoria y transferencia cuando aumenten las visitas.

1. En tu proveedor de DNS, apuntá el registro `A` del dominio o subdominio a la IPv4 del VPS. Configurá `AAAA` solo si el servidor recibe tráfico por IPv6.
2. Permití TCP 80 y 443 hacia el VPS. Conservá tu acceso de administración. El contenedor de la app solo comparte el puerto 3000 con Caddy dentro de Docker.
3. Ejecutá lo siguiente en el VPS, con un usuario que pueda usar Docker. Reemplazá el dominio de ejemplo por el tuyo.

```sh
git clone https://github.com/cacostama/CausePy.git
cd CausePy
printf '%s\n' 'DOMAIN=rios.example.com' > .env
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=60 app caddy
```

Cuando el dominio resuelva al servidor, [Caddy](https://caddyserver.com/docs/automatic-https) se ocupa del certificado y la redirección a HTTPS. Abrí tu dominio con HTTPS y verificá `/healthz`. Para probar por HTTP en tu equipo con Compose, copiá `.env.example` a `.env` y usá `http://localhost`.

Los volúmenes de Compose conservan las últimas mediciones guardadas y los certificados entre reinicios. Evitá borrar los volúmenes si querés conservar esos datos. El archivo `.env` queda fuera de Git y de la compilación de Docker.

### Actualizar el código del VPS

Para desplegar cambios del repositorio, ejecutá en el directorio del proyecto lo siguiente.

```sh
git pull --ff-only
docker compose up -d --build
docker compose ps
```

Las mediciones se renuevan automáticamente sin ejecutar esos comandos. Para consultar los errores de las fuentes, usá `docker compose logs -f app`.

## Probar en tu computadora

Usá Node.js 24 y npm. Los comandos también funcionan en PowerShell.

```sh
git clone https://github.com/cacostama/CausePy.git
cd CausePy
npm ci
npm test
npm start
```

Entrá en [localhost, puerto 3000](http://127.0.0.1:3000). Si descargaste el ZIP, abrí la carpeta extraída y empezá con `npm ci`. Las pruebas compilan el proyecto y simulan fallas de red sin consultar a los organismos. Para iniciar sin pruebas, ejecutá `npm run build` antes de `npm start`.

## Datos y frecuencia

El proceso Node consulta las fuentes en segundo plano, aunque no haya navegadores conectados. La interfaz solicita las copias al servidor y muestra la fecha de la medición. La hora de consulta puede ser posterior a la lectura original.

| Fuente | Frecuencia de consulta del servidor |
| --- | --- |
| [Avisos meteorológicos de la DMH](https://www.meteorologia.gov.py/avisos/) | 1 minuto |
| [Estaciones meteorológicas](https://www.meteorologia.gov.py/emas/) | 3 minutos |
| [Niveles convencionales](https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php) y [automáticos](https://www.meteorologia.gov.py/nivel-rio/indexautomatica.php) | 10 minutos. Las mediciones convencionales son diarias |
| [Estados hidrológicos de SIAGUAPY](https://siaguapy.mades.gov.py/alertas-hidrologicas) | 10 minutos |
| [Boletín de pronóstico hidrológico de la DMH](https://www.meteorologia.gov.py/publicaciones/) | 30 minutos. El boletín es semanal |
| Historial de la estación elegida | Bajo demanda, con caché de 15 minutos |

Las proyecciones a 7 y 14 días se cuentan desde la fecha de emisión. El panel informa el margen del boletín. La diferencia mostrada se calcula desde la medición indicada para cada puerto. Si cambia el formato del PDF y se detecta un nuevo informe que no se puede interpretar, el panel remite al informe oficial y oculta las cifras anteriores. La copia de respaldo tiene fechas fijas y deja de mostrarse al vencer.

Si hay un error de red, el servidor vuelve a intentar la consulta. Para niveles y clima se marca la última copia guardada. Ante una falla de verificación, se retiran los avisos y clasificaciones de riesgo. Una falla de red no significa que no haya peligro.

En el mapa, el color de cada punto es la clasificación de SIAGUAPY y el triángulo indica si el nivel subió o bajó. Solo se asigna un estado si coinciden el puerto, la fecha y el nivel. SIAGUAPY clasifica seis puertos: los demás figuran sin clasificar, lo que no significa que no haya peligro. El botón de WhatsApp comparte la lectura con su fecha y un enlace directo a la estación (`/?estacion=2000086218`).

## Predicción propia (experimental)

Además del boletín, el panel calcula una predicción a 1, 3, 7 y 14 días para cinco puertos. Se muestra aparte y rotulada como experimental.

- **Modelo.** Una regresión ridge suma los cambios de nivel de los últimos 14 días en las estaciones río arriba: `nivel(t+h) = nivel(t) + β₀ + Σ βⱼ·cambioⱼ`.
- **Rango.** Es una predicción conforme: parte del error que no se superó en al menos el 90% de los casos pasados. Se ensancha cuando el río se mueve rápido o cuando fallan las últimas predicciones.
- **Acierto.** Significa que la medición cayó dentro del rango, no que el valor central sea exacto. A más días, más ancho es el rango.
- **Cuándo se publica un plazo.** Debe llegar al 90% en el examen desde 2019, en el 20% de días de mayor movimiento y en la crecida de 2026, y tener menos error que suponer que el nivel no cambia. Los demás figuran en evaluación.
- **Límites.** No usa lluvias. La crecida de 2026 supera los niveles con los que aprendió el modelo. El método se ajustó en tres versiones mirando el mismo examen, así que la prueba más confiable es el acierto en vivo que se guarda en la base de datos.

Para volver a entrenar, dejá correr el servidor para que complete `data/cauce.db` y ejecutá lo siguiente.

```sh
node scripts/historial.mjs
node scripts/entrenar.mjs --guardar
npm test
```

El historial viene de [ANA de Brasil](https://www.snirh.gov.br/hidroweb/) y, para Alberdi, de la serie pública de Puerto Formosa que difunde el [INA de Argentina](https://alerta.ina.gob.ar/). Guardá el directorio `data` para conservar el registro de aciertos.

## Base de datos

El servidor guarda en `data/cauce.db` (SQLite, incluido en Node.js) lo necesario para comprobar y mejorar las predicciones. No guarda datos de los visitantes.

| Tabla | Contenido |
| --- | --- |
| `levels` y `corrections` | Nivel diario de cada estación y las lecturas que la DMH corrigió después |
| `predictions` | Cada predicción emitida, incluidos los plazos en evaluación que no se muestran |
| `bulletins` | Estimaciones del boletín oficial, para comparar |
| `weather` | Temperatura, humedad, lluvia y viento, una fila por estación y hora |
| `fetches` | Consultas correctas y fallidas por fuente y día |

Para ver los aciertos y el estado de las fuentes, ejecutá `node scripts/informe.mjs`. En un VPS, copiá antes el respaldo a tu computadora y pasá su ruta.

```sh
docker compose cp app:/app/data/cauce-respaldo.db .
node scripts/informe.mjs cauce-respaldo.db
```

- La primera vez se importa `archivo.json`, el formato anterior, sin borrarlo.
- Cada día se renueva `cauce-respaldo.db`. Si la base se daña, se aparta y se usa ese respaldo. Está en el mismo disco, así que conviene copiarlo a otro lugar de vez en cuando.
- La base no puede superar 2 GiB. Si no se puede escribir, el panel sigue funcionando y `/healthz` muestra `diskOk` en falso.

## Vigilancia y respaldo externo

Dos tareas de GitHub Actions controlan el sitio desde afuera. Solo funcionan desde la rama principal y necesitan el secreto `SITE_URL` con la dirección pública, sin barra final.

```sh
gh secret set SITE_URL --body https://rios.example.com
```

- **Vigilancia.** Cada 15 minutos, aproximadamente, revisa la página, el disco, el certificado y cuánto hace que cada fuente responde. Si algo falla en tres intentos, abre un aviso en Issues y lo asigna al dueño del repositorio. Lo cierra cuando todo vuelve a la normalidad.
- **Respaldo diario.** Descarga `/api/respaldo`, comprueba que la copia sirva y la guarda 90 días en la pestaña Actions. En un repositorio público, cualquiera con cuenta de GitHub puede descargarla. No tiene datos de visitantes.
- **Restaurar.** Con la app detenida, copiá el archivo como `cauce.db` en el volumen de datos, con el usuario `node` como dueño, y volvé a iniciarla.

GitHub desactiva las tareas programadas de un repositorio público tras 60 días sin actividad. Avisa antes por correo y se reactivan desde Actions.

## Verificación antes de compartir

- Abrí `/healthz`. El estado `ok` confirma que las consultas recientes funcionaron. `degraded` indica que hay una fuente pendiente, una falla o un problema de almacenamiento. Cada fuente incluye el último éxito disponible en UTC. El código HTTP 200 solo indica que la aplicación responde.
- Contrastá las fechas, el puerto y las cifras con las fuentes oficiales. Si cambian el HTML o el PDF, revisá `lib/dmh.ts` y `lib/forecast-reader.ts`.
- Probá la dirección en el celular sin iniciar sesión. Para un sitio de uso público, conviene supervisar la disponibilidad desde fuera del VPS y tener a mano los enlaces de la DMH.

## Créditos

Datos de la Dirección de Meteorología e Hidrología de Paraguay y de SIAGUAPY del MADES. Coordenadas de referencia y cartografía simplificada de [Natural Earth](https://www.naturalearthdata.com/). Tipografía Inter con licencia incluida en [OFL.txt](public/fonts/OFL.txt). El proyecto es independiente de los organismos citados.
