ладно, вот скрипт на C++: читает **manifest JSON**, грузит **правильный ONNX под нужную длину окна**, парсит CSV с колонками `FHR,UC`, готовит тензор `(1,2,T_ctx)`, гоняет **onnxruntime**, делает `sigmoid`, опционально `cummax` по горизонтам, по желанию применяет **пороги** из `calibration.json`, и печатает мини-отчёт.

## Как собрать

```bash
# зависимости: onnxruntime + nlohmann-json (header-only)
# пример сборки (подкорректируй пути):
g++ -std=c++17 infer_onnx_pack.cpp -o infer \
  -I/path/to/onnxruntime/include -L/path/to/onnxruntime/lib -lonnxruntime
# если nlohmann-json не системный, добавь -I/path/to/nlohmann_json/include
```

## Как запускать

```bash
./infer \
  --manifest artifacts_multi/patternnet_pack.json \
  --csv ../../dataset/database/signals/1001.csv \
  --minutes 15 \
  --apply-cummax \
  --calib ../../dataset/labels/v1_basic_relaxed/calibration.json
```

## Код (целиком, с комментариями)

```cpp
// infer_onnx_pack.cpp
// C++17. Прогон мульти-модели (пак ONNX под разные окна).
// Вход: manifest JSON, CSV (FHR,UC), минуты окна. Выход: logits/вероятности по (H,P).