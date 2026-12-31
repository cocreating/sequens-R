# Sequens-R · Plan de ejecución de Orbit 2.0 y Audio Engine 2.0

**Instrucción para un chat nuevo:** «Lee PLAN.md y ejecuta la siguiente fase disponible hasta su cierre».

Este archivo contiene el encargo común, la cola de trabajo, las instrucciones de cada fase y el relevo. Puedes indicar una fase concreta («Ejecuta la fase 07 de PLAN.md») o pedir varias explícitamente. Por defecto, completa **una fase por chat**. Empieza a trabajar sin pedir al usuario que copie prompts, resuma conversaciones o repita decisiones documentadas.

## 1. Elegir el trabajo

1. Lee este archivo completo, `README.md`, `src/lib/orbit/README.md`, `.agents/docs/architecture-decisions.md` y la documentación específica de la fase. Inspecciona `git status -sb`, `git log -5 --oneline`, `git diff`, `git diff --cached` y la versión de `PLAN.md` en la rama remota si hay acceso. Si existen cambios locales, identifica su procedencia y consérvalos. No sobrescribas trabajo ajeno. Contrasta este registro con código, pruebas y commits antes de repetir una fase.
2. La tabla es la única cola. Reanuda primero una fase EN CURSO o una EN ESPERA que ya tenga la evidencia que faltaba. Después elige la primera PENDIENTE cuyas dependencias estén satisfechas. Una fase CERRADA cumple sus requisitos. Si la instrucción señala una fase bloqueada, completa primero su prerrequisito viable e informa del motivo. Si solo queda trabajo físico, especifica los datos concretos que faltan.
3. Marca la fila EN CURSO. Ejecuta el encargo común, el de esa fila y el cierre. No te limites a proponer código. Si una parte requiere hardware o escucha, termina las demás tareas de la fase y registra EN ESPERA con la evidencia exacta que falta. No repitas mediciones que ya estén registradas. El chat siguiente puede continuar por otra fila independiente.
4. Si el usuario pide todas las fases disponibles, aplica este ciclo en orden hasta agotar las fases ejecutables. No infieras autorización para publicar por leer este plan. Si pide commit y push, incluye el relevo, verifica la rama y comprueba el despliegue según el README.

| ID | Encargo | Requiere | Estado | Modelo recomendado | Razonamiento |
|---|---|---|---|---|---|
| 01 | Orbit Core · Drums y Euclid | — | CERRADA | — | — |
| 02 | Validación de WASM y decisiones de audio | 01 | EN ESPERA | GPT-6.2 Sol | Medium |
| 03 | Orbit Melody · Acid y Bass | 01 | CERRADA | GPT-6.3 Astra | High |
| 04 | DSP Core Rust | 02 y decisión favorable para ampliar DSP | PENDIENTE | GPT-6.3 Astra | XHigh |
| 05 | Acid Engine 2.0 | 04 | PENDIENTE | GPT-6.3 Astra | High |
| 06 | Bass Engine 2.0 | 04 | PENDIENTE | GPT-6.3 Astra | High |
| 07 | Orbit Melody · Synth y Arp | 03 | CERRADA | GPT-6.2 Sol | High |
| 08 | Synth Engine 2.0 | 04 | PENDIENTE | GPT-6.3 Astra | High |
| 09 | Drums Engine 2.0 | 04 | PENDIENTE | GPT-6.3 Astra | High |
| 10 | Orbit Resonator y Drone | 01 | CERRADA | GPT-6.2 Sol | High |
| 11 | Orbit Harmony · Chords | 01 | CERRADA | GPT-6.2 Sol | High |
| 12 | Orbit Modulation y Automation · Mod y CC | 01 | PENDIENTE | GPT-6.3 Astra | High |
| 13 | Procesamiento máster | 04 | PENDIENTE | GPT-6.3 Astra | XHigh |
| 14 | Orbit Piano | 03, 11 | PENDIENTE | GPT-6.3 Astra | High |
| 15 | Orbit Rack | 03, 07, 10, 11, 12, 14 | PENDIENTE | GPT-6.3 Astra | High |
| 16 | Studio Quality y exportación | 02–15 resueltas | PENDIENTE | GPT-6.3 Astra | XHigh |

El orden expresa prioridad. Las dependencias separan edición y sonido. Una decisión técnica negativa en 02 puede cerrar la validación con evidencia, pero no autoriza las ampliaciones bloqueadas. Registra qué se descarta, qué debe corregirse y cuándo reevaluarlo. Ajusta la cola si se acuerda un cambio de alcance y conserva su justificación.

### Selección de modelo

El usuario elige el modelo al abrir el chat. Las recomendaciones son orientativas. Si la opción indicada no está disponible, trabaja con el modelo activo sin detener la fase. Para mantener una única configuración en todo el proyecto, se recomienda **GPT-6.3 Astra · Medium**.

Para chats dedicados exclusivamente a tareas auxiliares, usa estas referencias. Si la tarea forma parte de una fase, conserva la configuración de esa fase.

| Tarea independiente | Modelo recomendado | Razonamiento |
|---|---|---|
| Documentación | GPT-6 Luna | Medium |
| Commit y push | GPT-6 Luna | Low |
| Ejecución de pruebas | GPT-6.2 Sol | Low |
| Revisión visual y responsive | GPT-6.1 Terra | Medium |
| Corrección de errores habituales | GPT-6.2 Sol | Medium |
| Auditoría de arquitectura | GPT-6.3 Astra | High |
| Investigación de problemas DSP | GPT-6.3 Astra | XHigh |

## 2. Encargo común que forma parte de cada fase

Actúa como arquitecto y desarrollador de Sequens-R. Audita primero las rutas reales, contratos, consumidores y pruebas del cambio. Reutiliza el código previo. Implementa la solución mínima completa, añade pruebas de regresión, ejecútalas, corrige fallos atribuibles al cambio y documenta el resultado. Responde en español y mantén la interfaz en inglés.

- Svelte 5, TypeScript estricto, Vite, PWA local-first, CSS nativo mobile-first, tokens y breakpoints existentes. Usa las herramientas Svelte disponibles para comprobar los componentes. Evita dependencias nuevas salvo necesidad técnica documentada.
- Conserva `Pattern`, `NoteEvent`, generadores deterministas, semillas, slots, escenas, racks, historial, autosave y enlaces anteriores. Respeta las excepciones de serialización existentes. No cambies esquemas para guardar una vista. Si una edición requiere nuevos datos persistentes, define antes compatibilidad, migración y pruebas de ida y vuelta. Presupuesto de enlaces de cinco módulos ≤ 400 bytes y control de todos los tipos según AD-023.
- Un solo transporte y scheduler en `src/lib/audio/scheduler.ts`. Lee la posición audible del motor. No regeneres patrones en cada frame. Respeta pausa, parada, swing, cambios cuantizados, MIDI, render offline y stems. No agregues otro estado musical. El borrador temporal de un gesto se descarta al cancelar y se confirma una vez al soltar.
- **Orbit** trabaja con datos musicales. Usa `src/lib/orbit/{core,adapters}.ts`, `src/lib/ui/Orbit*.svelte`, `ModulePlate.svelte`, `src/App.svelte` y `src/lib/state/{rack,history}.ts`. No cambies DSP, worklets ni voces. No supongas que todos los eventos son golpes, que todas las pistas tienen 16 pasos o que una pista visual corresponde a un canal MIDI. Mantén el editor compacto y las instancias independientes.
- **Audio** trabaja con las voces, `voice-factory.ts`, `rack-graph.ts`, `wasm-modules.ts`, worklets, `wasm/` y `src/lib/export/bounce.ts`. No cambies los eventos, los generadores ni Orbit para acomodar un kernel. Conserva rutas publicadas y compara con la referencia antes de sustituirlas. WASM por sí solo no garantiza mejor sonido. Mide la mejora y su coste.
- **AD-021 a AD-023** siguen vigentes. Antes de completar la aceptación física y auditiva de 02, no añadas voces WASM ni cambies el motor predeterminado. No inventes escuchas, informes C10 ni aprobaciones. Conserva la política específica de Resonator si falta su kernel.

## 3. Encargos revisados por fase

### 01 · Orbit Core — referencia cerrada

Lee [el contrato y la evidencia](src/lib/orbit/README.md). Mantén Drums, Euclid, sus gestos y la biblioteca local de 12 clips. El contrato actual proyecta anillos y eventos, acepta cambios de parámetros numéricos y usa un codec MIDI rítmico. Las siete familias están tipadas. Solo existen dos adaptadores en esta base. No repitas el refactor.

### 02 · Validación WASM — siguiente encargo

Lee [la hoja de aceptación](.agents/docs/wasm-acceptance-sheet.md), [el PoC](.agents/docs/wasm-engine-poc.md), AD-020–023, `rust-toolchain.toml`, `scripts/verify-wasm.mjs`, diagnósticos y `tests/e2e/wasm-engine.spec.ts`. Busca informes reales antes de pedirlos. Audita los cuatro kernels ya publicados (Acid, Tape, Hall y Resonator), sus flags, carga, errores, fallback, paridad en directo/offline y presupuestos. No reinstales ni actualices Rust por defecto.

1. Ejecuta los controles comunes, `npm run wasm:verify`, `npm run bench:acid-wasm`, `npm run bench:acid-wasm:chrome` si hay navegador, E2E de WASM, efectos, Resonator y aislamiento. Registra versiones, dispositivo, commit, sample rate, resultados y límites. Distingue microbenchmark de carga de audio real.
2. Crea o actualiza un informe versionado con los resultados y campos vacíos para la evidencia ausente. Usa la hoja original como protocolo. En Android físico de referencia y producción, comprobar **All loaded**, ejecutar A1–A4 de diez minutos con 16 módulos. Registrar media ≤ 0,5, pico ≤ 0,8, cero underruns y cero XRuns. Recoger escucha B1–B7 y todos los presets de Resonator. No sustituyas esos datos por emulación.
3. Si faltan datos, deja instrucciones breves para recoger solo los que faltan y marca EN ESPERA. La siguiente fase independiente es 03. Con evidencia suficiente, documenta las decisiones sobre Acid TS/WASM, Tape/Hall, polifonía y presets de Resonator, slides a 48 kHz y autorización de nuevas voces. Si un límite falla, define la corrección mínima y su repetición. No cambies defaults durante la medición.

### 03 · Orbit Melody — Acid y Bass

Estudia los generadores y sus esquemas reales. Extrae una proyección melódica compartida que conserve pitch, octava, inicio fraccionario, duración, intensidad, silencios, acentos y slides cuando existan. Dibuja notas y arcos legibles, incluido el cruce del final de ciclo. Permite selección, inspección y edición de los controles musicales admitidos por cada generador. Usa sus límites reales. Separa el recuento de notas de las etiquetas rítmicas. Conserva semilla y slot al cambiar parámetros.

No fuerces la edición manual por nota si el modelo no la conserva. No reutilices el mapeo GM de Drums para melodías. Habilita solo operaciones y formatos que puedan guardar y recuperar sus datos. Verifica extremos de longitud, silencio, cambios de tonalidad, Undo/Redo, recarga y equivalencia de eventos MIDI con ambos kernels de Acid. El editor debe funcionar sin iniciar audio.

### 04 · DSP Core Rust

Con 02 resuelta favorablemente, revisa el workspace Cargo y las cuatro interfaces actuales. Extrae únicamente utilidades repetidas y necesarias para las siguientes voces, como inicialización a sample rate, suavizado, buffers y reinicio. Especifica ABI, memoria preasignada, validación de parámetros y ciclo de vida por instancia. Evita asignaciones, bloqueo, red y logging en el procesamiento de audio. Conserva toolchain fijada, compilación fuera del worklet y build Vercel sin Rust. Verifica independencia de instancias y tamaños de bloque, determinismo, muestras finitas y binarios reproducibles. Documenta cualquier diferencia de bytes antes de actualizar artefactos.

### 05 · Acid Engine 2.0

Parte de `acid-dsp.ts`, `acid-wasm.ts`, `acid.worklet.ts` y `wasm/acid-kernel`. Aplica únicamente mejoras respaldadas por la decisión de 02. Compara osciladores, filtro, resonancia, envolventes, acento, slides y oversampling a 44,1 y 48 kHz. Incluye la frase de estrés de la hoja de escucha, reinicio y notas consecutivas. Conserva la referencia TypeScript mientras la decisión no autorice retirarla. Prueba que el mismo patrón produce los mismos eventos con ambos motores y que Orbit no cambia.

### 06 · Bass Engine 2.0

Audita la voz Bass publicada y sus presets, tracking, transitorios, subgrave, drive y filtrado. Define una referencia medible antes de implementar una ruta Rust/WASM optativa sobre 04. Comprueba fase, aliasing, DC, envolventes rápidas, cambios de nota, nivel percibido y coste frente a Web Audio. Conserva el enrutamiento y la compatibilidad de proyectos. No promociones una ruta más costosa sin mejora acreditada.

### 07 · Orbit Melody — Synth y Arp

Reutiliza la proyección de 03. Para Synth muestra contorno, rango y duración. Para Arp representa dirección, velocidad, extensión y gate con la resolución del patrón. Usa el contexto real de Chords que recibe `modulePattern` al activar Follow Chords. Prueba cambio y desaparición del origen, varias instancias, escenas y undo. Verifica que los cambios en Chords actualizan la vista sin escribir notas derivadas en el slot.

### 08 · Synth Engine 2.0

Lee el plan de Synth, AD-013 y los refrescos de audio. Parte del grafo monofónico actual. Evalúa osciladores, mezcla, modulación, tracking, respuesta del filtro y envolventes. Reutiliza 04 para las partes con beneficio demostrado. Conserva presets, legato, valores automatizables, monitor y bounce. Compara timbre y nivel con la versión publicada y mide coste en un rack denso.

### 09 · Drums Engine 2.0

Estudia las ocho voces procedurales y kits vigentes. Mide transitorios, ruido determinista, envolventes, saturación, colas, solapamiento y coste por voz. Implementa mejoras justificadas con una ruta comprobable por kit. Preserva el orden de pistas, mapas MIDI, swing, máscaras de 32 bits y comportamiento de Orbit. Prueba silencio, golpes simultáneos, paso 32, cambios de kit y equivalencia de render repetido.

### 10 · Orbit Resonator y Drone

Usa una vista de eventos para excitaciones de Resonator y otra de campo continuo para Drone. Distingue duración musical de cola de síntesis. Representa voces superpuestas, evolución y ciclos sin inventar ataques, muestrear PCM ni consultar el kernel por frame. Reutiliza controles del generador. Prueba reproducción detenida, drones largos, wrap, varias instancias y disponibilidad musical de Resonator cuando el motor WASM no carga.

### 11 · Orbit Harmony — Chords

Representa acordes, voces simultáneas, notas escalonadas por strum, duración y contexto tonal. Reutiliza el contexto armónico existente para agrupar notas sin perder desplazamientos reales. Permite editar los parámetros disponibles y comprobar su efecto sobre Arp y Piano. No asumas un acorde por compás. Verifica inversiones y silencios si el modelo los admite, cambios de escala, límites del ciclo, persistencia y exportación polifónica.

### 12 · Orbit Modulation y Automation — Mod y CC

Lee los generadores `mod.ts` y `cc.ts`, la automatización del rack, el transporte y la salida MIDI. Representa curvas con valores reales de 0 a 127, número de CC, canal y resolución temporal. Distingue LFO generado de automatización dibujada. Incorpora un callback tipado para la ruta de automatización existente si es necesario. Al arrastrar, previsualiza localmente y confirma un gesto. No envíes MIDI al dibujar frames. Prueba extremos, cambio de canal, múltiples LFO, canales desactivados, cancelación, limpieza, recarga y ausencia de CC duplicados.

### 13 · Procesamiento máster

Audita `rack-graph.ts`, `fx.worklet.ts`, Tape, Hall, Clean, Room y los ajustes de delay existentes. Define primero la carencia medible. Implementa únicamente los procesos acordados, con bypass transparente, niveles comparables, control de feedback, protección contra valores no finitos y suavizado. Conserva el sonido de proyectos previos y documenta qué incluye el máster y qué se excluye de cada stem. Mide latencia, margen, picos, colas, coste C10 y paridad de la ruta de exportación. No dupliques procesadores ya presentes.

### 14 · Orbit Piano

Lee [Piano Roll Pro](.agents/docs/piano-roll-pro.md). Usa `pianoEditorPattern` y la ruta real de edición de notas del piano roll. Añade al contrato una operación tipada para patrones editados, conservando el slot y el original completo al acortar el loop. Permite seleccionar, insertar, mover, redimensionar y borrar notas, cambiar velocidad y acento, y audicionar por la ruta existente. Prueba notas coincidentes, acordes, notas fuera de la longitud visible, teclado y gestos táctiles. Alterna piano roll y Orbit y verifica que ambas vistas conservan el mismo resultado tras undo, guardado y recarga.

### 15 · Orbit Rack

Muestra una vista conjunta del rack activo a partir de los adaptadores registrados. Identifica módulos por ID estable, incluso con tipos repetidos. Respeta orden, color, mute, solo, escenas y ciclos independientes. Permite seleccionar un módulo, abrir su editor y volver con el foco restaurado. No fuerces un ciclo global ni copies eventos en otro store. Evita modales superpuestos y renderiza solo lo visible. Mide rendimiento con 16 módulos, cambio de rack durante reproducción, escenas, móvil estrecho y movimiento reducido.

### 16 · Studio Quality y exportación

Revisa todos los cambios aprobados, decisiones descartadas, incidencias abiertas y comparativas. Audita `bounce.ts`, `wav.ts`, `zip.ts`, `smf.ts` y los assets PWA. Verifica WAV y stems alineados, duración y colas, nivel, silencios, clipping, valores finitos, render reproducible, MIDI, archivos compartidos antiguos y funcionamiento offline. Mantén las diferencias intencionadas entre monitor, mezcla y stems documentadas. Prueba exportación en racks mixtos y cancelación ante fallos. Ejecuta `npm run verify`, `npm run wasm:verify` y las aceptaciones físicas aplicables. Entrega la matriz final de compatibilidad, límites conocidos, decisiones de publicación y método de reversión. No declares completada una validación pendiente.

## 4. Pruebas y cierre obligatorio

- Añade pruebas unitarias de cada contrato nuevo y E2E de los flujos afectados. Ejecuta `npm run check`, `npm test`, `npm run build` y `npm run check:bundle` (≤ 200 KiB gzip) para cambios de implementación. Verifica `git diff --check`. En cambios exclusivamente documentales comprueba rutas, coherencia, dependencias y diff.
- Orbit: `npm run test:e2e -- tests/e2e/orbit` y las suites propias del instrumento. Comprueba teclado, foco, Escape, tap, arrastre y cancelación, un gesto por undo, redo, Solo, playhead, pausa, stop, slots, persistencia y MIDI cuando corresponda. Compara 320, 375, 800 y 1440 px, contraste y movimiento reducido. No confundas emulación con dispositivo real.
- Audio: añade pruebas del kernel, rutas de error, renders y rendimiento. Ejecuta `npm run wasm:verify` cuando corresponda y comprueba directo y offline a 44,1 y 48 kHz. Para cambios compartidos ejecuta además la suite E2E completa. No actualices snapshots o umbrales solo para hacer pasar las pruebas.
- Si Playwright aborta antes de ejecutar aserciones, identifica el error. Si Codex permite aprobación puntual, solicítala para el comando concreto. Si el entorno la bloquea, deja el comando de Terminal desde la raíz y completa las demás comprobaciones. Distingue fallos reales de bloqueos del entorno. Contrasta los resultados comunicados con el informe disponible. No uses un resultado viejo como evidencia de código nuevo.
- Actualiza la fila de la fase, el README si cambia el uso y la documentación técnica en `.agents/docs/` cuando sea escribible. Si está protegida, usa un documento versionado junto al código y enlázalo aquí. Registra las decisiones que cambien contratos. Revisa cambios ajenos al terminar. No uses `git add .` ni descartes modificaciones de terceros.
- Añade una entrada al registro inferior. Si queda trabajo automático viable dentro de la fase, ejecútalo antes de cerrar. Resume al usuario los resultados, las limitaciones y los archivos modificados.
- Recalcula la siguiente fase elegible según la sección 1 después de actualizar la cola. Anota en el relevo y al final de la respuesta **Próximo chat · Fase NN · Encargo · Modelo · Razonamiento**, usando los valores de la fila elegida. Si no queda ninguna fase ejecutable, indica el bloqueo concreto o el cierre del plan. No hace falta redactar otro prompt.

## 5. Registro de relevo

Formato para cada entrada: fecha · ID · estado · referencia de código o commit de partida · cambios y decisiones · pruebas con resultados · pendientes externos y comando para reanudar · siguiente fase elegible con modelo y razonamiento. Usa el historial Git para obtener el SHA del propio cierre, sin inventarlo antes de crear el commit.

### 2026-12-28 · 01 · CERRADA

- Base `4fd9a0a` → [Orbit Core a0c58c3](https://github.com/cocreating/sequens-R/commit/a0c58c38c89b46c7d8d9094f0591e1a8b64187d5). Drums y Euclid comparten editor y registro. Sin cambios en DSP, scheduler, esquemas ni dependencias. [Contrato y evidencia](src/lib/orbit/README.md).
- 230 pruebas unitarias y 6 E2E Orbit aprobadas. Chrome desde el Terminal local resolvió el bloqueo SIGABRT del sandbox. Svelte sin diagnósticos, build correcto, 147,31 KiB gzip. Comparación visual a 320, 375 y 1440 px. Queda la prueba táctil de Orbit en móvil físico, independiente del protocolo de audio C10.
- Los encargos de 02–16 se han actualizado a partir del orden acordado y el código publicado. Cambios principales: separar la validación física de las tareas de edición, no duplicar los cuatro kernels, exigir operaciones específicas de notas y automatización, y limitar MIDI a codecs compatibles.
- Al iniciar el siguiente chat, comprueba primero si ya hay informes A1–A4 y B de la hoja de aceptación. Si 02 queda EN ESPERA por mediciones físicas, la siguiente opción independiente es 03 (GPT-6.3 Astra · High).
- **Próximo chat · Fase 02 · Validación de WASM y decisiones de audio · GPT-6.2 Sol · Medium**

### 2026-12-28 · 02 · EN ESPERA

- Base `9163716`. Auditoría completa de los cuatro kernels WASM publicados (`acid-kernel`, `tape-delay`, `hall-reverb`, `resonator`), flags, carga, fallback, paridad directo/offline y diagnósticos C10. Informe versionado creado en [wasm-validation-report.md](.agents/docs/wasm-validation-report.md). Sin cambios en defaults ni en código de audio; AD-021 a AD-023 siguen vigentes y las fases de ampliación DSP (`04`+) permanecen bloqueadas. Se conservaron los cambios locales preexistentes en `PLAN.md` (columnas de modelo y razonamiento).
- Pruebas automatizadas en macOS 26.7.3 (`arm64`, Apple M3 Pro, Node `v26.12.1`, Rust `1.97.0`, Chrome `159.0.8154.113`): `npm run check` (0 errores/advertencias), `npm test` (28 archivos, 230 pruebas aprobadas), `npm run build` (35 entradas PWA), `npm run check:bundle` (147,31 KiB / 200 KiB gzip), `npm run wasm:verify` (4/4 `.wasm` bit-idénticos con `--locked`), `npm run test:e2e -- tests/e2e/wasm-engine.spec.ts tests/e2e/audio-effects.spec.ts tests/e2e/resonator-audio.spec.ts tests/e2e/resonator.spec.ts tests/e2e/isolation.spec.ts` (13/13 aprobadas; los 8 presets de Resonator entre −17,96 y −18,04 LUFS-I, ≤ −3,70 dBTP, DC ≤ −119 dBFS; worklet Acid 100 % idéntico a 44,1 kHz y 92,3 % a 48 kHz por la esquina AD-021). Microbenchmarks (distintos de carga de audio real): Node `0,67×`/`0,87×`; Chrome 159 `1,39×` (1×) y `1,97×` (2×) con huella común `df307b5d`.
- Pendientes externos para cerrar 02 (no repetir las pruebas automáticas): en Android físico de referencia sobre producción (`sequens-r.vercel.app`), confirmar `WebAssembly modules: All loaded` tras Play, ejecutar pasadas C10 de 10 min A1–A4 con 16 módulos a 140 BPM (media ≤ 0,5, pico ≤ 0,8, 0 underruns, 0 XRuns) y recoger escucha B1–B7 más los 8 presets de Resonator según [wasm-acceptance-sheet.md](.agents/docs/wasm-acceptance-sheet.md). Para reanudar 02, pegar los 4 informes C10 y las notas B1–B7/Resonator en un chat e indicar «Reanuda la fase 02 de PLAN.md con esta evidencia».
- **Próximo chat · Fase 03 · Orbit Melody · Acid y Bass · GPT-6.3 Astra · High**

### 2026-12-28 · 03 · CERRADA

- Base `25b148c`. Implementado **Orbit Melody** para Acid y Bass (AD-025). Proyección melódica compartida extraída en `src/lib/orbit/melody.ts` (pitch, octava científica, inicio fraccionario, duración, arcos con cruce del final de ciclo en dos segmentos horarios, velocidad/intensidad, silencios, acentos, slides con destino resuelto y `activeMelodyNoteIndex`). Contratos ampliados en `src/lib/orbit/core.ts` (`OrbitControl.options`, `OrbitTrack.melody`, `formatEventCount` separando `note`/`notes` de `hit`/`hits`) y adaptadores `acid` y `bass` registrados en `src/lib/orbit/adapters.ts` derivando controles directamente desde `acidParamSchema` y `bassParamSchema` con sus límites reales (`steps` 4–32, 6 estilos de Bass, etc.). Sin edición manual ficticia por nota, sin Solo por pista (monofónicos sin `event.lane`) ni codec MIDI rítmico/GM incompatible; sin cambios en generadores, DSP, worklets, voces, scheduler, esquemas ni dependencias. `OrbitWheel.svelte` y `OrbitEditor.svelte` renderizan rueda pitch-radial, guías de octava, arcos, conectores de slide, tira de notas/silencios, inspector y controles sin ramas específicas por instrumento. Documentación actualizada en [src/lib/orbit/README.md](src/lib/orbit/README.md), [README.md](README.md) y [AD-025](.agents/docs/architecture-decisions.md).
- Pruebas ejecutadas y aprobadas: `npm run check` (0 errores/advertencias), `svelte-autofixer` (0 incidencias en `OrbitWheel.svelte` y `OrbitEditor.svelte`), `npm test` (29 archivos, 235 pruebas aprobadas incluyendo `tests/unit/orbit-melody.test.ts` y `tests/unit/orbit.test.ts`), `npm run build` (35 entradas PWA), `npm run check:bundle` (153,76 KiB / 200 KiB gzip), `npm run test:e2e -- tests/e2e/orbit tests/e2e/phase73.spec.ts tests/e2e/phase74.spec.ts tests/e2e/wasm-engine.spec.ts` (16/16) y suite E2E completa `npm run test:e2e` (87/87 en 41,3 s), cubriendo edición sin audio, extremos 4 y 32 pasos, silencio (`Fill = 0`), cambios de tonalidad, preservación de semilla y slot, Undo/Redo, persistencia tras recarga, equivalencia byte-a-byte de exportación MIDI de Acid entre kernels TS y WASM, playhead con pausa/stop y movimiento reducido, toque emulado, 0 violaciones axe y verificación visual a 320, 375, 800 y 1440 px.
- Pendientes externos: prueba táctil en móvil físico (común a Orbit; independiente de la validación física C10 de la fase 02). Si ya se dispone de los informes físicos C10 y escuchas B1–B7/Resonator, se puede reanudar la fase 02 (`GPT-6.2 Sol · Medium`); en caso contrario, la siguiente fase ejecutable en cola según la sección 1 es 07.
- **Próximo chat · Fase 07 · Orbit Melody · Synth y Arp · GPT-6.2 Sol · High**

### 2026-12-30 · 07 · CERRADA

- Base `88b1b21`. Implementado **Orbit Melody** para **Synth** y **Arp** (AD-026), reutilizando íntegramente `src/lib/orbit/melody.ts` sin cambios en generadores, DSP, worklets, voces, scheduler, esquemas ni dependencias. Ampliado `src/lib/orbit/core.ts` con `OrbitTrackContext` y `OrbitTrack.context`; registrados los adaptadores `synth` y `arp` en `src/lib/orbit/adapters.ts` derivando controles reales de `synthParamSchema` y `arpParamSchema`. Synth muestra contorno (`Motif`..`Drift`), rango de notas/octavas y duración (`8–64` pasos y gate); Arp representa dirección, velocidad (`1/4` a `1/32` con inicios fraccionarios de medio paso), extensión, gate y el contexto real de Chords que recibe `modulePattern` (`Following <Chords>`, `No Chords · Key fallback` o `Key chord`), actualizando la vista ante cambios, escenas, reemplazo o borrado del origen sin escribir notas derivadas en el slot. `OrbitEditor.svelte` renderiza el distintivo de contexto de forma genérica y `OrbitWheel.svelte` ajusta el etiquetado exterior para ciclos > 32 pasos y el tamaño de objetivos densos para arpegios `1/32` (32 notas en 16 pasos). Documentación actualizada en [src/lib/orbit/README.md](src/lib/orbit/README.md), [README.md](README.md) y [AD-026](.agents/docs/architecture-decisions.md).
- Pruebas ejecutadas y aprobadas: `npm run check` (0 errores/advertencias), `svelte-autofixer` (0 incidencias en `OrbitEditor.svelte` y `OrbitWheel.svelte`), `npm test` (29 archivos, 239 pruebas aprobadas incluyendo `tests/unit/orbit.test.ts` y `tests/unit/orbit-melody.test.ts`), `npm run build` (35 entradas PWA), `npm run check:bundle` (154,26 KiB / 200 KiB gzip), `npm run test:e2e -- tests/e2e/orbit-core.spec.ts tests/e2e/orbit-midi.spec.ts tests/e2e/orbit-melody.spec.ts tests/e2e/synth.spec.ts tests/e2e/phase4.spec.ts` (25/25) y suite E2E completa `npm run test:e2e` (91/91 en 44,0 s), cubriendo extremos 8–64 pasos y `density = 0`, `1/32` y `1/4` en Arp, cambios/escenas/borrado/undo de Chords sin escribir en el slot de Arp, varias instancias independientes, selección táctil, 320–1440 px sin desbordamiento y 0 violaciones axe.
- Pendientes externos: prueba táctil en móvil físico (común a Orbit; independiente de la validación física C10 de la fase 02). Si ya se dispone de la evidencia física/auditiva de 02 se puede reanudar (`GPT-6.2 Sol · Medium`); en caso contrario, la siguiente fase ejecutable en cola según la sección 1 es 10.
- **Próximo chat · Fase 10 · Orbit Resonator y Drone · GPT-6.2 Sol · High**

### 2026-12-31 · 10 · CERRADA

- Base `efa34ff`. Implementado **Orbit Resonator y Drone** (AD-027) sin cambios en generadores, DSP, worklets, voces, scheduler, esquemas ni dependencias. Ampliado `src/lib/orbit/core.ts` (`OrbitTrackContext` con `sound`, `bpm` y `engineNotice`; `OrbitTrack.field`) y `src/lib/orbit/melody.ts` (`overlapCount`, `maxOverlap`, `activeMelodyNoteIndices`, `OrbitSynthesisTail` con `tailSegments` y `tailWraps`). Creada la proyección de campo continuo `src/lib/orbit/field.ts` (`projectFieldLane`, `activeFieldSegmentIndex`, `harmonicStackAt`, `formatBarSpan`) y registrados `resonator` y `drone` en `src/lib/orbit/adapters.ts` reutilizando `resonatorParamSchema` y `droneParamSchema` con sus límites reales. Resonator usa una vista de eventos de excitación que ilumina simultáneamente voces superpuestas y distingue los arcos sólidos de duración musical (gate MIDI) de los halos discontinuos de cola de síntesis declarativa (incluido el cruce de fin de ciclo), manteniendo edición y exportación MIDI disponibles aunque falle la carga del motor WASM (AD-022/AD-023, aviso no bloqueante desde `src/App.svelte`). Drone usa una vista de campo continuo con 2–4 anillos concéntricos y carriles proporcionales sin rejilla de pasos ni ataques inventados, marcas por compás (`B1`–`B8`) para ciclos largos de 1–8 compases (16–128 pasos), ancla ininterrumpida, costuras de deslizamiento y wrap al inicio de ciclo, pila armónica superpuesta, distinción explícita entre duración musical y envolvente de síntesis declarativa, y **Solo** transitorio por voz con sujeción segura de carril al reducir `Voices`. Documentación actualizada en [src/lib/orbit/README.md](src/lib/orbit/README.md), [README.md](README.md) y [AD-027](.agents/docs/architecture-decisions.md).
- Pruebas ejecutadas y aprobadas: `npm run check` (0 errores/advertencias), `svelte-autofixer` (0 incidencias en `OrbitWheel.svelte`, `OrbitEditor.svelte` y `App.svelte`), `npm test` (30 archivos, 247 pruebas aprobadas incluyendo `tests/unit/orbit.test.ts` y `tests/unit/orbit-field.test.ts`), `npm run build` (35 entradas PWA), `npm run check:bundle` (160,10 KiB / 200 KiB gzip) y suite E2E completa `npm run test:e2e` (95/95 en 48,2 s, incluyendo `tests/e2e/orbit-field.spec.ts`, `resonator*.spec.ts`, `drone*.spec.ts` y `wasm-engine.spec.ts`), cubriendo reproducción detenida, excitaciones superpuestas y cola/wrap de Resonator, edición Orbit y exportación SMF con `resonator-*.wasm` bloqueado, drones largos de 8 compases / 128 pasos y 4 voces con wrap, Solo + playhead con movimiento reducido, varias instancias independientes, persistencia tras recarga, toque emulado, revisión visual en producción a 320, 375, 800 y 1440 px sin desbordamiento y 0 violaciones axe.
- Pendientes externos: prueba táctil en móvil físico (común a Orbit; independiente de la validación física C10 de la fase 02). Si ya se dispone de la evidencia física/auditiva de 02 se puede reanudar (`GPT-6.2 Sol · Medium`); en caso contrario, la siguiente fase ejecutable en cola según la sección 1 es 11.
- **Próximo chat · Fase 11 · Orbit Harmony · Chords · GPT-6.2 Sol · High**

### 2026-12-31 · 11 · CERRADA

- Base `d8dd7cc`. Implementado **Orbit Harmony** para **Chords** (AD-028) sin cambios en generadores, DSP, worklets, voces, scheduler, esquemas ni dependencias. Creada la proyección armónica compartida `src/lib/orbit/harmony.ts` (`projectHarmony`, `activeHarmonyChordIndex`, `activeHarmonyVoiceIndices`, `formatChordBars`) y ampliados `src/lib/orbit/core.ts` (`OrbitTrack.harmony`, `OrbitTrackContext.musicalKey` y `module`, contador `chord`/`chords`) y `src/lib/orbit/adapters.ts` registrando `chords` sobre `chordEventsForModule` y `chordsParamSchema`. `OrbitWheel.svelte` y `OrbitEditor.svelte` renderizan genéricamente desde `track.harmony` sin ramas por instrumento: rueda pitch-radial con pilas de voces simultáneas, curvas discontinuas de strum, arcos por voz con cruce de fin de ciclo, dial por compases para ciclos > 32 pasos (hasta 256 pasos / 16 compases sin asumir un acorde por compás), símbolos de acorde, cifrado romano, detección de inversiones y silencios/descansos, inspector de voces con inicios fraccionarios reales, insignia de consumidores (`Feeds Arp & Piano`) y los cuatro controles reales (`Chords` 1–8, `Quality`, `Duration` 4–32, `Strum` 0–100%). Documentación actualizada en [src/lib/orbit/README.md](src/lib/orbit/README.md), [README.md](README.md) y [AD-028](.agents/docs/architecture-decisions.md).
- Pruebas ejecutadas y aprobadas: `npm run check` (0 errores/advertencias), `svelte-autofixer` (0 incidencias en `OrbitWheel.svelte` y `OrbitEditor.svelte`), `npm test` (31 archivos, 253 pruebas aprobadas incluyendo `tests/unit/orbit.test.ts` y `tests/unit/orbit-harmony.test.ts`), `npm run build` (35 entradas PWA), `npm run check:bundle` (166,04 KiB / 200 KiB gzip) y suite E2E completa `npm run test:e2e` (99/99 en 49,9 s, incluyendo `tests/e2e/orbit-harmony.spec.ts`), cubriendo reproducción detenida, voces simultáneas vs strum al 100% en acordes de 9.ª con inicios fraccionarios reales, extremos `1×4` (4 pasos / 1 pulso) y `8×32` (256 pasos / 16 compases), cambios de escala, propagación en vivo a Arp (`Follow chords`) y Piano (`Stamp chord`), Undo/Redo, preservación de slot y semilla, persistencia tras recarga, exportación polifónica SMF Type 1, playhead con pausa/stop y movimiento reducido, varias instancias independientes, toque emulado a 375 px, revisión responsive a 320, 375, 800 y 1440 px sin desbordamiento y 0 violaciones axe.
- Pendientes externos: prueba táctil en móvil físico (común a Orbit; independiente de la validación física C10 de la fase 02). Si ya se dispone de la evidencia física/auditiva de 02 se puede reanudar (`GPT-6.2 Sol · Medium`); en caso contrario, la siguiente fase ejecutable en cola según la sección 1 es 12.
- **Próximo chat · Fase 12 · Orbit Modulation y Automation · Mod y CC · GPT-6.3 Astra · High**
