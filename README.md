**English** · [Русский](README.ru.md)

# FetalCare · CTG monitoring prototype

Our team built this prototype for LCT 2025 to show how a cardiotocography (CTG) signal travels from a simulated monitor to a browser dashboard. The system handles two time series, fetal heart rate and uterine activity. It combines a C++ gateway, a Go service, a React interface and a separate signal analysis module.

**Engineering demonstration only.** Use synthetic data in an isolated environment. Keep patient records and clinical devices out of the demo. The charts, alerts and analysis output must not guide clinical decisions.

[Presentation in Russian](https://disk.yandex.ru/d/Ji9GDGFhGr_Wrw) · [Dashboard source](frontend/src/features/monitoring/components/ClinicalDashboard.tsx) · [Architecture](docs/tech-doc.md)

## Preview two synthetic signals

With Git and Bun installed, run the [signal generator](frontend/src/features/monitoring/data/mockDataset.ts) directly. This preview needs no patient files, serial port, database or running services.

```bash
git clone https://github.com/gulldan/lct2025-kvadriceps-fetal-public.git
cd lct2025-kvadriceps-fetal-public
bun -e '
import { mockMonitoringDataset } from "./frontend/src/features/monitoring/data/mockDataset.ts"
for (const [channel, values] of Object.entries(mockMonitoringDataset)) {
  const peaks = Array.from({ length: 60 }, (_, i) =>
    Math.max(...values.slice(i * 240, (i + 1) * 240)))
  const low = Math.min(...peaks)
  const span = Math.max(1, Math.max(...peaks) - low)
  const plot = peaks.map(v => "▁▂▃▄▅▆▇█"[Math.round(7 * (v - low) / span)])
  console.log(channel, values.length, plot.join(""))
}
'
```

Expect two lines, `fetalHeartRate` and `uterineContraction`, each with **14,400 samples** (60 minutes at 4 Hz). Each character shows one minute’s maximum. The rows use separate scales. Random noise changes the exact values on every run. This preview exercises the generator only.

## Follow one sample through the prototype

| Stage | What to inspect |
| --- | --- |
| Replay | The [C++ emulator](embed/module2/src/emulator.cpp) reads paired CSV files or a WFDB recording and writes to a serial port. |
| Transport | The [gateway](embed/module1/src/main.cpp) parses incoming samples and streams them to the backend over gRPC. |
| Storage | The [Go service](backend/main.go) provides HTTP endpoints and stores metadata in SQLite. [Parquet code](backend/internal/pkg/parquet/parquet.go) handles signal history. |
| Display | The [API client](frontend/src/shared/api/bff.ts) connects the application to the backend. The dashboard displays both channels and an event timeline. |
| Analysis | The [C++ runner](ml-service/module4/ctg/src/runner.cpp) processes saved recordings. The [Python example](ml-service/module4/example.py) shows how to inspect output. |

<details>
<summary>Replay synthetic data with Docker Compose</summary>

Use a clean clone on an isolated Linux host with Docker Compose, Bun and `socat`. Review the [deployment settings](devops/README.md) and [port mappings](devops/docker-compose.yml) first. Published ports can be reachable from other machines. Keep the demo off public networks.

The [CSV replay script](embed/start_csv.sh) expects two directories absent from a fresh clone. From the repository root, create a synthetic pair. The command refuses to overwrite existing files. The two channels come from the same generator as the preview, sampled again.

```bash
bun -e '
import { mkdirSync, writeFileSync } from "node:fs"
import { mockMonitoringDataset as d } from "./frontend/src/features/monitoring/data/mockDataset.ts"
for (const [name, values] of Object.entries({ bpm: d.fetalHeartRate, uterus: d.uterineContraction })) {
  const dir = "embed/data/regular/1/" + name
  mkdirSync(dir, { recursive: true })
  const rows = Array.from(values, (v, i) => [i / 4, v].join(","))
  writeFileSync(dir + "/synthetic.csv", rows.join("\n") + "\n", { flag: "wx" })
}
'
```

Run the following from the **repository root**. The [port helper](embed/prepare_com.sh) replaces the local `dev/virtual-tty` link and starts a background `socat` process. Use a fresh directory without an existing port at that path.

```bash
sh embed/prepare_com.sh
docker compose -f devops/docker-compose.yml up --build
```

Check the dashboard at `http://localhost:4173`, the HTTP API under `http://localhost:8080/api` and gRPC at `localhost:3000`. If the charts stay empty, check both CSV directories and the virtual port before inspecting the emulator and gateway logs. The terminal preview does not test this integration.

Stop the services with `docker compose -f devops/docker-compose.yml down`. The host-side `socat` process runs separately. Stop only the process created for this demo.

</details>

<details>
<summary>Run individual components for development</summary>

Start each block in a separate shell at the repository root, with Compose stopped.

**Backend.** The [Go module](backend/go.mod) specifies Go 1.25.1. [Configuration](backend/internal/config/config.go) requires a JWT secret. This command uses OpenSSL to generate a temporary local value.

```bash
cd backend
FHIR_JWT_SECRET="$(openssl rand -hex 32)" FHIR_HTTP_ADDR=127.0.0.1:8080 FHIR_GRPC_ADDR=127.0.0.1:3000 go run .
```

**Frontend.** The [development server](frontend/tools/dev.ts) defaults to port 3000, which gRPC also uses. Set it explicitly and visit `http://localhost:5173`. The dashboard depends on backend data. The synthetic preview above runs independently.

```bash
cd frontend
bun install --frozen-lockfile
PORT=5173 BFF_DEV_PROXY_ORIGIN=http://localhost:8080 bun run dev
```

For a standalone frontend binary, use `bun run build:single` from `frontend/` and run `./dist/frontend-single`. See [frontend instructions](frontend/README.md) for API configuration.

**Analysis.** The [Docker image](ml-service/module4/Dockerfile) builds the streaming server only. For a separate `ctg_runner` build, review [CMake dependencies](ml-service/module4/CMakeLists.txt) and [module notes](ml-service/README.md), including C++20, Eigen, matio and the DSPFilters paths.

```bash
cd ml-service/module4
cmake -S . -B build -DMODULE4_BUILD_SERVER=OFF -DMODULE4_BUILD_RUNNER=ON
cmake --build build --target ctg_runner
```

The runner expects a compatible MAT recording. The CSV files above are for the emulator. See [gateway and emulator setup](embed/README.md) for serial transport and the [WFDB launcher](embed/start_wfdb.sh) for a second input format.

</details>

## Project notes

[User guide](docs/user-guide.md) · [Algorithms](docs/algo.md) · [Research notebooks](research/README.md)

The project notes are in Russian. They describe the hackathon prototype and experiments. They do not establish clinical validity.
