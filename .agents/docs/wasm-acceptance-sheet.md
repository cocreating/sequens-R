# Hoja de pruebas · motor WebAssembly (AD-020 a AD-023)

Cierra las dos puertas que solo se pueden cerrar a mano: la carga de audio en el Android de referencia y la escucha. Hasta que esta hoja esté rellena, ningún kernel WebAssembly pasa a ser el motor por defecto y no se añaden voces WASM nuevas (AD-023).

**Antes de empezar**
- Usa la versión desplegada en Vercel, no la local. Si la PWA muestra una versión antigua, recarga dos veces.
- Móvil cargado al 100 % o enchufado, sin modo ahorro de batería, con el resto de apps cerradas.
- En **Workspace → Diagnostics** comprueba que **WebAssembly modules** dice **All loaded** después de pulsar Play. Si dice *Unavailable*, anótalo y para: el resto de medidas no valdrían.
- Cada pasada usa **Prepare 16-module C10 rack**, Play y **Start 10-minute run**. Al acabar, pulsa el botón de copiar el informe y pégalo debajo de cada pasada. El informe ya incluye qué kernel del Acid corrió y si cargaron los módulos.

## Parte A · Carga de audio en Android (C10)

Haz las pasadas en este orden y en la misma sesión. Si una pasada falla por algo ajeno (una llamada, la pantalla se apagó), repítela.

| # | Configuración | Cómo prepararla | Media | Pico | Underruns | XRuns | ¿Pasa? |
|---|---|---|---|---|---|---|---|
| A1 | Base (TS, Clean, Room) | Interruptor **WebAssembly Acid kernel** apagado y recarga. *Acid kernel* debe decir TypeScript. | | | | | |
| A2 | Acid en WASM | Enciende el interruptor y recarga. *Acid kernel* debe decir WebAssembly. Mismo rack. | | | | | |
| A3 | A2 con Tape y Hall | Mixer → Rack master: **Delay type: Tape**, **Reverb type: Hall**. Sube Delay return y Reverb return a 60. | | | | | |
| A4 | A3 con Resonator | Borra el módulo *C10 Synth 1* y añade un **Resonator** con el preset Temple Bell, para seguir con 16 módulos. | | | | | |

Límites de C10: media ≤ 0,5, pico ≤ 0,8, underruns = 0, XRuns = 0.

**Cómo leer el resultado**
- **A2 contra A1** decide el Acid. Si A2 tiene la media más baja, o igual, hay base para un AD que haga del WASM el kernel por defecto y retire el de TypeScript. Si es claramente peor, el Acid se queda en TS y el interruptor sigue siendo experimental.
- **A3 contra A2** es lo que cuestan Tape y Hall. Si A3 se sale de los límites, no pueden ser los valores por defecto.
- **A4** es la puerta del Resonator (AD-022). Si se sale de los límites, hay que bajar su polifonía en móvil.

## Parte B · Escucha

Con auriculares buenos o monitores y a volumen moderado. Marca ✓ si te convence, ✗ si no, y escribe en una línea el porqué (por ejemplo «demasiado mareo a partir de 60 de wear» o «la cola del Hall suena metálica»).

**Delay y reverb** (Mixer → Rack master; envía Chords o Bass al delay y a la reverb)

| Prueba | ✓/✗ | Nota |
|---|---|---|
| B1 · Clean con wear 0→100 (AD-020) | | |
| B2 · Clean con drive 60+ y feedback ~80 | | |
| B3 · Tape: cambia la división de 1/4 a 1/16 mientras suena | | |
| B4 · Tape frente a Clean con los mismos mandos | | |
| B5 · Hall frente a Room: cola y nivel (sin saltos de volumen) | | |

**Resonator** (Add Module → Resonator; escucha cada preset unos 30 segundos)

| Preset | ✓/✗ | Nota |
|---|---|---|
| Night Harp | | |
| Silk Koto | | |
| Wood Bar | | |
| Temple Bell | | |
| Glass Bowl | | |
| Bowed String | | |
| Singing Glass | | |
| Hammered Wire | | |
| Nivel parecido entre presets al cambiar | | |

**Acid a 48 kHz (AD-021)**: preset por defecto, slides acentuados y resonancia alta. ¿Oyes algún chasquido o pitido al llegar al slide? Esto decide si se corrige el filtro, lo que cambiaría un poco el sonido del Acid publicado.

| Prueba | ✓/✗ | Nota |
|---|---|---|
| B6 · Acid TS, slides acentuados | | |
| B7 · Acid WASM, la misma frase | | |

## Qué pasa después

Pega las tablas rellenas y los informes en el hilo del proyecto. Con eso:
1. Se escribe el AD que decide el kernel del Acid por defecto y si se retira el de TypeScript.
2. Se decide si Tape y Hall pueden ser valores por defecto o se quedan como opción.
3. Se ajustan los presets o la polifonía del Resonator que no pasen.
4. Se decide si se corrige el filtro del Acid (AD-021).
5. Solo entonces se plantean voces WASM nuevas.
