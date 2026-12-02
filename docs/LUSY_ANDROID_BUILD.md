# Lusy — estado del proyecto y preparación Android

> Documento de seguimiento. La APK aún no se ha generado y las pruebas en un teléfono Android real siguen pendientes.

## Identidad y configuración
- Nombre: Lusy.
- Application ID: `com.micheljhaxon.lusy`.
- Base Android: Capacitor 8.
- Se conserva el sistema actual de selección y carga de avatares VRM; el usuario mantiene el control sobre el avatar elegido.

## Cambios implementados en la rama `feature/lusy-visual-refresh`
- Interfaz móvil violeta con superficies translúcidas, chat flotante y controles compactos.
- Español como idioma inicial en instalaciones nuevas y migración única a español para instalaciones anteriores; después se respeta la elección manual del usuario.
- Traducción estática y dinámica ampliada para navegación, configuración, voz y ayuda de TTS, mensajes de error, opciones del avatar, paneles de compañera, recuerdos, tareas, fondos, descubrimiento y controles de RA/VR. La revisión final de todas las pantallas todavía está pendiente.
- Fondo local `assets/ambient/lusy-bedroom.svg` como ambientación predeterminada, manteniendo el selector de fondos personalizados.
- Ajuste en `src/gltf-viewer/MobileSupport.js` para no interpretar la reducción temporal del viewport al abrir el teclado Android como un giro físico del teléfono.
- Módulo independiente `src/audio/VoiceNoteRecorder.js` conectado al chat: grabación, vista previa, reproducción, descarte y envío explícito de notas de voz.
- El audio se codifica y se envía a Gemini como `inlineData`; el mensaje del chat incluye un reproductor durante la sesión. Dictado y TTS siguen siendo funciones separadas.
- Se conservan los motores existentes de voz, animación y proveedores de IA.
- La persistencia segura de ajustes/API keys está preparada mediante el plugin nativo de almacenamiento seguro; falta comprobar el flujo final dentro de la APK instalada.

## Validación técnica completada
- `npm ci`: correcto.
- `npm audit`: 0 vulnerabilidades después de actualizar dependencias indirectas en `package-lock.json`. No fue necesario cambiar `package.json`.
- `npm run lint:check`: correcto.
- `npm run test:ci`: 291 suites y 6.322 pruebas aprobadas.
- GitHub Actions — Behavior Director: 83 suites y 1.945 pruebas aprobadas.
- Pruebas de notas de voz: 4 aprobadas.
- GitHub Actions — Wardrobe visual audit: aprobado.

La comprobación global de formato de Prettier todavía señala archivos con formato pendiente. No se reformatearon en bloque para evitar introducir cambios de estilo masivos ajenos a la funcionalidad.

## Pendiente antes de compilar la APK
1. **Notas de voz:** probar en Android real la grabación, vista previa, descarte, reproducción y envío; confirmar el MIME real de MediaRecorder y la respuesta del modelo Gemini configurado. Las notas no se conservan al cerrar la sesión.
2. **Cámara y avatar:** validar que cámara, zoom, posición y encuadre se mantienen al abrir/cerrar el teclado y el chat, y al girar el teléfono.
3. **Fondo:** confirmar que el SVG aparece detrás del canvas y que un fondo personalizado seleccionado sigue teniendo prioridad.
4. **Idioma:** revisar todas las pantallas, ajustes, estados, errores y mensajes para completar la traducción al español.
5. **Android nativo:** comprobar almacenamiento seguro de claves, TTS del sistema y permisos de micrófono desde una instalación real.
6. **Compilación:** cuando se completen las comprobaciones anteriores, sincronizar Capacitor y generar una APK de prueba; después instalarla y repetir las pruebas de aceptación.

## Secuencia técnica prevista para la compilación
1. `npm ci`
2. `npm audit`
3. `npm run lint:check`
4. `npm run test:ci`
5. `npm run android:prepare`
6. `npx cap sync android`
7. Compilar con Gradle en modo debug para la primera APK de prueba.
8. Instalar en el teléfono y ejecutar las pruebas de aceptación de avatar, chat, teclado, audio, almacenamiento y fondos.

## Estado actual
- Rama: `feature/lusy-visual-refresh`.
- PR #1: borrador, abierto y sin fusionar.
- Dependencias: auditadas; cero vulnerabilidades conocidas en la comprobación ejecutada.
- Pruebas automatizadas: aprobadas en el último commit verificado.
- Pruebas en Android real: pendientes.
- APK: no generada.
- No fusionar ni desplegar hasta completar la revisión funcional y aprobar la prueba en dispositivo.
