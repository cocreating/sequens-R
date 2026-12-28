# Informe de validación · Motor WebAssembly (Fase 02)

Estado: **EN ESPERA** — validación automatizada, reproducibilidad de binarios y auditoría de código completadas; faltan las mediciones físicas en Android de referencia (Parte A: A1–A4) y la escucha humana (Parte B: B1–B7 y presets de Resonator).

Protocolo original: [wasm-acceptance-sheet.md](wasm-acceptance-sheet.md) · PoC y gates: [wasm-engine-poc.md](wasm-engine-poc.md) · Decisiones vigentes: [AD-020 a AD-023](architecture-decisions.md).

> Ningún valor por defecto se ha modificado durante esta validación (Acid permanece en TypeScript, Delay en Clean, Reverb en Room) y **no se autorizan nuevas voces WASM** (Fases 04, 05, 06, 08, 09 y 13 siguen bloqueadas) hasta completar las tablas de las Partes A y B.

---

## 1. Entorno y referencia de la medición automatizada

| Campo | Valor |
|---|---|
| Fecha | 2026-12-28 |
| Commit base | `9163716090e4263be8e5d7279c23b5d66ca6f3e5` (`main`) |
| Equipo | Apple M3 Pro (`arm64`), macOS 26.7.3 (`25G342`) |
| Node / npm | `v26.12.1` / `11.20.0` |
| Rust / Cargo (`rust-toolchain.toml`) | `rustc 1.97.0 (2d8144b78 2026-07-07)` / `cargo 1.97.0 (c980f4866 2026-06-30)` |
| Navegador (Playwright / bench) | Google Chrome `159.0.8154.113` (`darwin-arm64`) |
| Sample rates comprobados | 44.100 Hz y 48.000 Hz |

---

## 2. Auditoría de los cuatro kernels publicados

| Kernel | Artefacto (`src/lib/audio/wasm/`) | Tamaño (bruto / gzip) | SHA-256 (12 hex) | Flag / default | Fallback ante fallo | Paridad directo / offline |
|---|---|---|---|---|---|---|
| Acid | `acid-kernel.wasm` | 17,38 kB / 5,78 kB | `8c974693d689` | `localStorage` (`sequens-r:acid-kernel`), default `typescript` | Kernel TypeScript (`acid-dsp.ts`) | `AcidVoice` + `acid.worklet.ts` en `engine.ts` y `bounce.ts` |
| Tape delay | `tape-delay.wasm` | 16,84 kB / 7,48 kB | `0c4a6f6c5c53` | `RackMixState.delayType` (`0` Clean / `1` Tape), default `0` | Delay nativo Clean en `RackAudioGraph` | `RackAudioGraph(..., fxWorklets=true)` + `fx.worklet.ts` en directo y `bounce.ts` |
| Hall reverb | `hall-reverb.wasm` | 10,40 kB / 4,62 kB | `844cc629729d` | `RackMixState.reverbType` (`0` Room / `1` Hall), default `0` | Convolver nativo Room en `RackAudioGraph` | `RackAudioGraph(..., fxWorklets=true)` + `fx.worklet.ts` en directo y `bounce.ts` |
| Resonator | `resonator.wasm` | 28,34 kB / 10,40 kB | `7d6b58feffce` | Módulo de tipo `resonator` (solo WASM, AD-022) | Sin gemelo TS: avisa (`RESONATOR_UNAVAILABLE_MESSAGE`), queda en silencio y mantiene MIDI y el resto del rack | `ResonatorVoice` + `resonator.worklet.ts` en `engine.ts` y `bounce.ts` |

- **Carga y caché offline (`wasm-modules.ts`):** carga same-origin única en hilo principal, `WebAssembly.compile` y paso por `processorOptions` al worklet. Workbox precachea los 4 `.wasm` (35 entradas totales, 772,45 KiB).
- **Diagnósticos y trazabilidad C10 (`DiagnosticsPanel.svelte`, `phase7-acceptance.ts`):** muestran `Acid kernel` y `WebAssembly modules` (`All loaded` / `Unavailable: …`) y ambos se incluyen en el informe Markdown copiado por el arnés C10.
- **Presupuestos comprobados:**
  - JavaScript inicial: **147,31 KiB gzip** / límite 200,00 KiB.
  - Enlaces compactos de 5 módulos (AD-023): ≤ 400 bytes en 200 racks aleatorios (verificado en `tests/unit/phase7.test.ts` y `tests/unit/share.test.ts`).

---

## 3. Resultados de comprobaciones automatizadas

### 3.1 Controles comunes y reproducibilidad WASM

| Comando | Resultado | Detalle |
|---|---|---|
| `npm run check` | PASA | 0 errores, 0 advertencias (`svelte-check`) |
| `npm test` | PASA | 28 archivos, 230 pruebas unitarias |
| `npm run build` | PASA | Producción + PWA (`dist/sw.js`, 35 entradas precacheadas) |
| `npm run check:bundle` | PASA | 147,31 KiB gzip / 200,00 KiB |
| `npm run wasm:verify` | PASA | Los 4 `.wasm` coinciden byte a byte con build limpio `--locked` (Rust 1.97.0) |

### 3.2 Paridad DSP (unitarias + worklet real en Chrome)

| Prueba | Sample rate / modo | Resultado | Límite / nota |
|---|---|---|---|
| `acid-wasm.test.ts` (Node v26.12.1) | 44.100 Hz · 1× | −193,6 dB dif., Δ sonoridad 0,0000 dB, 100,0 % idéntico | Pasa (< −60 dB, ≤ 0,01 dB) |
| `acid-wasm.test.ts` (Node v26.12.1) | 44.100 Hz · 2× | −146,3 dB dif., Δ sonoridad 0,0000 dB, 99,4 % idéntico | Pasa |
| `acid-wasm.test.ts` (Node v26.12.1) | 48.000 Hz · 1× | −344,6 dB dif., Δ sonoridad 0,0000 dB, 100,0 % idéntico | Pasa |
| `acid-wasm.test.ts` (Node v26.12.1) | 48.000 Hz · 2× | −91,2 dB dif., Δ sonoridad 0,0000 dB, 97,0 % idéntico | Pasa |
| `audio-effects.spec.ts` (worklet Chrome 159) | 44.100 Hz | 100,0 % idéntico, Δ energía 0,000 dB, dif. −329,6 dB | Pasa |
| `audio-effects.spec.ts` (worklet Chrome 159) | 48.000 Hz | 92,3 % idéntico, Δ energía 0,000 dB, dif. −16,9 dB | Esquina de estabilidad marginal conocida (AD-021, slides acentuados + resonancia alta); requiere escucha B6/B7 |
| `fx-wasm.test.ts` | 44.100 / 48.000 Hz | 11/11 pasan | Timing, decay 90 %, wear, drive, glide, Hall RT60 y determinismo |
| `resonator-kernel.test.ts` | 44.100 / 48.000 Hz | 9/9 pasan | Afinación < 3 cents (55–880 Hz), modos, finitud, robo de voces, determinismo |

### 3.3 Microbenchmarks de CPU (NO equivalen a carga de audio real)

> **Distinción obligatoria:** estos microbenchmarks miden el bucle puro del kernel Acid en un solo hilo sin grafo Web Audio, sin planificador, sin resto de módulos ni contención térmica/UI de Android. **No sustituyen** la medición de `AudioContext.renderCapacity` (Parte A) en el Android físico de referencia.

| Entorno | Modo | TS (× tiempo real) | WASM (× tiempo real) | Aceleración WASM/TS | Huella TS / WASM |
|---|---|---|---|---|---|
| Node `v26.12.1` (Apple M3 Pro, arm64) | 1× | 135× | 90× | 0,67× | — |
| Node `v26.12.1` (Apple M3 Pro, arm64) | 2× | 86× | 74× | 0,87× | — |
| Chrome `159.0.8154.113` (`darwin-arm64`) | 1× | 68× | 94× | **1,39×** | `df307b5d` / `df307b5d` |
| Chrome `159.0.8154.113` (`darwin-arm64`) | 2× | 39× | 77× | **1,97×** | `df307b5d` / `df307b5d` |

### 3.4 Suites E2E (Chrome 159.0.8154.113)

Comando ejecutado:
```bash
npm run test:e2e -- tests/e2e/wasm-engine.spec.ts tests/e2e/audio-effects.spec.ts tests/e2e/resonator-audio.spec.ts tests/e2e/resonator.spec.ts tests/e2e/isolation.spec.ts
```

Resultado: **13/13 pruebas aprobadas** (10,8 s):
- `isolation.spec.ts` (1/1): `crossOriginIsolated` activo en preview de producción.
- `wasm-engine.spec.ts` (3/3): carga HTTP 200 de los 4 `.wasm`, cambio en vivo a Tape y Hall sin errores ni advertencias de consola, persistencia local del interruptor Acid y aviso + estado `Unavailable: Resonator` al bloquear `resonator.wasm`.
- `audio-effects.spec.ts` (7/7): Clean/Room, wear/drive, Tape/Hall (eager y lazy) y worklet Acid TS vs WASM a 44.100 Hz y 48.000 Hz.
- `resonator.spec.ts` (1/1): flujo móvil `375 × 667` (añadir, editar, mutar, compartir, restaurar y axe).
- `resonator-audio.spec.ts` (1/1): calibración de los 8 presets dentro de −18 LUFS-I ± 1 LU, ≤ −1 dBTP y DC ≤ −60 dBFS:

| Preset | LUFS-I | True Peak (dBTP) | DC (dBFS) |
|---|---|---|---|
| `01-night-harp` | −17,96 | −3,99 | −123,91 |
| `02-silk-koto` | −18,04 | −3,70 | −126,12 |
| `03-wood-bar` | −18,01 | −6,62 | −123,39 |
| `04-temple-bell` | −17,99 | −7,36 | −119,85 |
| `05-glass-bowl` | −18,00 | −8,90 | −119,07 |
| `06-bowed-string` | −18,01 | −7,42 | −122,53 |
| `07-singing-glass` | −17,99 | −5,82 | −121,25 |
| `08-hammered-wire` | −18,02 | −7,21 | −120,99 |

---

## 4. Evidencia física pendiente · Parte A (Android de referencia en producción)

> **Protocolo obligatorio:** abrir [sequens-r.vercel.app](https://sequens-r.vercel.app/) en el Android físico de referencia (100 % batería o enchufado, sin ahorro de batería, resto de apps cerradas). Confirmar en **Workspace → Diagnostics** tras pulsar Play que **WebAssembly modules** indica **All loaded**. Ejecutar cada pasada con **Prepare 16-module C10 rack** (16 módulos, 140 BPM) y **Start 10-minute run**.
> **Límites C10:** Media ≤ 0,5 · Pico ≤ 0,8 · Underruns = 0 · XRuns = 0.

| Campo de sesión física | Valor |
|---|---|
| Fecha | *(pendiente)* |
| Modelo Android / SoC / versión OS | *(pendiente)* |
| Versión Chrome Android | *(pendiente)* |
| URL y versión/commit en producción | *(pendiente)* |
| Sample rate del dispositivo | *(pendiente)* |
| Estado **WebAssembly modules** tras Play | *(pendiente: debe ser `All loaded`)* |

| # | Configuración | Acid kernel reportado | Media (≤ 0,5) | Pico (≤ 0,8) | Underruns (= 0) | XRuns (= 0) | ¿Pasa? |
|---|---|---|---|---|---|---|---|
| A1 | Base (TS, Clean, Room) | | | | | | |
| A2 | Acid en WASM (Clean, Room) | | | | | | |
| A3 | A2 + Tape y Hall (Delay/Reverb return = 60) | | | | | | |
| A4 | A3 − *C10 Synth 1* + **Resonator** (*Temple Bell*) | | | | | | |

### Informes C10 copiados del arnés (pegar literales al recogerlos)

- **A1:** *(pendiente)*
- **A2:** *(pendiente)*
- **A3:** *(pendiente)*
- **A4:** *(pendiente)*

---

## 5. Evidencia auditiva pendiente · Parte B (Escucha humana)

> Con auriculares buenos o monitores a volumen moderado. Marcar `✓` o `✗` y añadir una nota breve.

### Delay y reverb (Mixer → Rack master; Chords o Bass enviados a delay y reverb)

| Prueba | ✓/✗ | Nota |
|---|---|---|
| B1 · Clean con wear 0→100 (AD-020) | | |
| B2 · Clean con drive 60+ y feedback ~80 | | |
| B3 · Tape: cambio de división 1/4 → 1/16 en reproducción | | |
| B4 · Tape frente a Clean con los mismos mandos | | |
| B5 · Hall frente a Room: cola y nivel (sin saltos de volumen) | | |

### Resonator (Add Module → Resonator; ~30 s por preset)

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

### Acid a 48 kHz (AD-021 · preset por defecto, slides acentuados, resonancia alta)

| Prueba | ✓/✗ | Nota |
|---|---|---|
| B6 · Acid TS, slides acentuados | | |
| B7 · Acid WASM, la misma frase | | |

---

## 6. Decisiones de audio (pendientes de Partes A y B)

| Decisión | Estado actual | Regla de resolución |
|---|---|---|
| Kernel Acid por defecto (TS vs WASM) y posible retirada de TS | **Abierta** (default: TypeScript) | A2 ≤ A1 en media y dentro de C10 + B7 aprobada |
| Promoción de Tape y Hall como valores por defecto | **Abierta** (defaults: Clean y Room) | A3 dentro de C10 + B3–B5 aprobadas |
| Polifonía móvil y ajuste de presets de Resonator | **Abierta** (6 voces, 8 presets) | A4 dentro de C10 + todos los presets de Resonator aprobados |
| Corrección del filtro ladder de Acid a 48 kHz (AD-021) | **Abierta** (sin cambios) | Evidencia de chasquido/pitido en B6/B7 |
| Autorización para nuevas voces WASM (desbloqueo de Fase 04) | **Bloqueada** (AD-023) | Cierre favorable de Partes A y B y registro del AD correspondiente |

---

## 7. Instrucciones breves para completar los datos que faltan

No hace falta repetir ninguna prueba automatizada ni microbenchmark salvo cambio de código. Para cerrar la Fase 02 solo falta recoger:

1. **En el Android físico de referencia** sobre [sequens-r.vercel.app](https://sequens-r.vercel.app/) (recargar dos veces si la PWA muestra una versión anterior):
   - Abrir **Workspace → Diagnostics**, pulsar Play y confirmar **WebAssembly modules: All loaded**.
   - Ejecutar **A1, A2, A3 y A4** (10 min cada una con **Prepare 16-module C10 rack** → Play → **Start 10-minute run**) y copiar el informe Markdown de cada pasada.
2. **Escucha con auriculares/monitores:**
   - Evaluar **B1–B5** (Clean wear/drive, Tape y Hall), los **8 presets de Resonator** (más homogeneidad de nivel) y **B6–B7** (Acid TS y WASM a 48 kHz con slides acentuados y resonancia alta).
3. Pegar los cuatro informes C10 y las notas B1–B7/Resonator en el próximo chat de reanudación de Fase 02 para rellenar las secciones 4–6 y emitir el AD de cierre.
