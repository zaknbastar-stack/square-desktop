# Building Square Desktop

## Local Windows build

Prerequisites:

1. Windows 10/11 x64 with WebView2 runtime.
2. Node.js 24+ and npm.
3. Rust stable **MSVC** toolchain (`rustup default stable-msvc` or
   `rustup toolchain install stable-x86_64-pc-windows-msvc`).
4. Microsoft C++ Build Tools (Desktop development with C++ workload) with the
   Windows SDK.
5. Tauri CLI (installed locally via `npm install`; no global install needed).

Commands from the repository root:

```bash
npm install
npm test
npm run build
cargo fmt --check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

Outputs:

| File | Purpose |
| --- | --- |
| `src-tauri/target/release/square-desktop.exe` | Portable executable (frontend embedded) |
| `src-tauri/target/release/bundle/nsis/Square Desktop_1.0.0_x64-setup.exe` | Per-user NSIS installer |

The NSIS bundler downloads its tooling on first use, so the first `tauri build`
needs internet access. The application is not code-signed.

## GitHub Actions (Windows runner)

`.github/workflows/build.yml` runs on `windows-latest` for pushes to `main` and for
manual `workflow_dispatch`:

1. `npm install --no-audit --no-fund`
2. `npm test` (Vitest: helpers, player and lyrics stores, mini-player and Now Playing component tests)
3. `npm run build` (TypeScript check + Vite build)
4. `cargo fmt --check`
5. `cargo test` (LRC/TTML parser, lyrics ranking, candidate scoring, entity decoding, LRCLIB parsing, sanitizer)
6. `npm run tauri build` (Rust release build, portable exe, NSIS installer)
7. Stages and uploads artifacts:
   - `square-desktop-windows-x64` → `Square-Desktop-1.0.0-portable.exe` and
     `Square-Desktop-1.0.0-setup.exe`
   - `build-logs` → build/test logs (uploaded even when a step fails)

Dependency lockfiles are not committed. npm and Cargo resolve the newest
compatible versions during install and build.

Download the artifacts from the workflow run summary or with the GitHub API.

## Notes on this development machine

The original local environment blocked execution of locally compiled Rust
proc-macro DLLs via Windows Smart App Control (error 4551 / 0xc0e90002), so the
full Rust/Tauri build and `cargo test` could not run on that machine. The source is
formatted with `rustfmt` and was statically reviewed; the GitHub Actions workflow is
the authoritative compile and test step. The produced binaries are unsigned and may
trigger SmartScreen or Smart App Control prompts on other machines.
