# Lusy — resumen de interfaz y preparación Android

> Documento de revisión previo a la compilación. No representa una APK ya generada ni una validación en dispositivo.

## Identidad y configuración Android
- Nombre de la aplicación: Lusy.
- Application ID: `com.micheljhaxon.lusy`.
- Base Android: Capacitor 8.
- El proyecto conserva el sistema actual de selección y carga de avatares VRM. No se reemplaza el avatar elegido por el usuario.

## Cambios incluidos en la rama `feature/lusy-visual-refresh`
- Nueva hoja de estilos móvil `styles/lusy-visual-refresh.css`: interfaz violeta, superficies translúcidas, chat flotante y controles compactos.
- Varias etiquetas visibles traducidas al español.
- Fondo ilustrado local `assets/ambient/lusy-bedroom.svg`, usado como ambientación visual predeterminada mediante CSS.
- Corrección en `src/gltf-viewer/MobileSupport.js`: cuando el teclado Android reduce el viewport, la orientación se consulta desde la orientación física de la pantalla cuando el navegador la expone, evitando tratar la apertura del teclado como un giro del teléfono.
- Se conserva la selección de VRM y los módulos existentes de voz, animación y proveedores de IA.
- Nuevo módulo independiente `src/audio/VoiceNoteRecorder.js`: captura notas con MediaRecorder, vista previa reproducible, descarte, límite de 2 minutos/15 MB y limpieza del micrófono/URL temporal. Se carga antes de `src/main.js` y no sustituye el dictado ni el TTS.

## Diseño objetivo
- Avatar 3D existente como protagonista, con encuadre frontal de rostro y busto.
- Habitación anime violeta y cálida como ambiente.
- Chat desplegable/translúcido que no tape todo el avatar.
- Campo de texto y controles de voz compactos.
- Mantener fondos personalizados y ajustes del usuario.

## Funciones que aún deben completarse o verificarse
1. Notas de voz: ya está añadido el módulo independiente de grabación y vista previa. Sigue pendiente conectar el Blob al historial/chat, enviarlo a un proveedor de IA que admita audio y mostrar/reproducir la nota en la conversación. El botón de dictado actual permanece separado. No se debe afirmar que el audio ya llega a Lusy.
2. Cámara: la protección de orientación está implementada, pero falta probar en Android que zoom, posición y objetivo se mantengan al abrir teclado, escribir, abrir/cerrar el chat y girar el teléfono.
3. Fondo: confirmar en dispositivo que el fondo SVG se ve detrás del canvas y que los fondos personalizados siguen teniendo prioridad al seleccionarlos.
4. Traducción: falta una revisión completa de todas las pantallas y mensajes para confirmar que toda la interfaz está en español.
5. Compilación: sincronizar dependencias y ejecutar validación antes de generar APK.

## Bloqueo conocido de dependencias
- `package.json` declara Capacitor 8 y el plugin de almacenamiento seguro.
- La sección raíz de `package-lock.json` consultada no refleja todas esas dependencias declaradas.
- GitHub Actions se detuvo en `npm ci`; por tanto, lint, pruebas y build no llegaron a ejecutarse.
- Se debe regenerar el lockfile con npm en un entorno Node/npm compatible y volver a ejecutar las comprobaciones.

## Pasos previstos de compilación (cuando el bloqueo esté resuelto)
1. `npm ci`
2. `npm run validate`
3. `npm run android:prepare`
4. `npx cap sync android`
5. Compilar el proyecto Android con Gradle en modo debug/release según el destino.
6. Instalar y probar la APK en el teléfono: arranque, avatar, zoom/cámara, chat/teclado, TTS, entrada de voz, fondos y persistencia.

## Estado
- Rama de trabajo: `feature/lusy-visual-refresh`.
- Revisión: PR #1, borrador, sin fusionar.
- APK: no generada.
- Pruebas Android reales: pendientes.
- No fusionar ni desplegar hasta revisar el resumen, completar los pendientes y aprobar la compilación.
