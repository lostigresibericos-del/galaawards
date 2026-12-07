# GALA AWARDS: cómo ponerla en internet

Esta app es un **servidor completo** (Express + base de datos SQLite + login propio).
No funciona en Vercel ni en Netlify, que solo alojan webs estáticas o funciones cortas.
Necesita un hosting que ejecute Node de forma continua y tenga **disco persistente**.

## Despliegue en Render

1. Sube el contenido de esta carpeta a un repositorio de GitHub (en la raíz, sin carpeta intermedia).
2. En render.com: **New → Blueprint**, elige tu repositorio. Lee `render.yaml` solo.
3. Cuando te lo pida, pega tu `GEMINI_API_KEY` (opcional: solo para la voz del narrador).
4. Pulsa **Apply**. Al terminar tendrás una URL `https://gala-awards.onrender.com`.

El disco de 1 GB (carpeta `data/`) guarda usuarios, galas, fotos y audios.
El plan `starter` de Render cuesta unos 7 USD/mes; sin disco, los datos se borran en cada reinicio.

## Variables de entorno

- `SESSION_SECRET`: se genera sola en Render.
- `GEMINI_API_KEY`: opcional, voz del narrador.
- `NODE_ENV=production`

## Probar en tu ordenador

    npm install
    npm run dev
