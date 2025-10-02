from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import pandas as pd

from .features import load_signal, window_generator, window_features
from .targets import TARGET_CONFIGS


def prepare_datasets(
    *,
    metadata_path: Path,
    signals_dir: Path,
    target_key: str,
    window_minutes: float,
    step_minutes: float,
    max_gap_seconds: float = 0.0,
) -> Tuple[pd.DataFrame, pd.Series, Dict[str, object], List[Dict[str, object]]]:
    if target_key not in TARGET_CONFIGS:
        raise KeyError(f"Unknown target '{target_key}'.")

    metadata = pd.read_csv(metadata_path)
    target_cfg = TARGET_CONFIGS[target_key]

    rows: List[Dict[str, object]] = []
    meta_rows: List[Dict[str, object]] = []
    skipped: List[Dict[str, object]] = []

    for meta_row in metadata.to_dict(orient="records"):
        record_id = int(meta_row["record_id"])
        fs = float(meta_row.get("fs", 4.0) or 4.0)
        window = int(window_minutes * 60 * fs)
        step = int(step_minutes * 60 * fs)
        max_gap_samples = int(max_gap_seconds * fs)
        if window < 1 or step < 1:
            continue

        signal_path = signals_dir / f"{record_id}.csv"
        signal = load_signal(signal_path)
        generated = False
        for start, end, fhr_slice, uc_slice in window_generator(
            signal,
            window,
            step,
            max_gap_samples=max_gap_samples,
        ):
            feats = {}
            feats.update(window_features(fhr_slice, uc_slice))
            rows.append(feats)
            meta_rows.append(meta_row)
            generated = True
        if not generated:
            skipped.append({"record_id": record_id, "reason": "no clean window"})

    features = pd.DataFrame(rows)
    if features.empty:
        raise ValueError("No windows available for training.")

    meta_df = pd.DataFrame(meta_rows)
    y = target_cfg["label_fn"](meta_df)

    drop_cols = {f"meta_{col}" for col in target_cfg.get("drop_columns", [])}
    features = features.drop(columns=["record_id"], errors="ignore")
    features = features[[c for c in features.columns if c not in drop_cols]]

    for column in features.columns:
        if features[column].dtype == "object":
            features[column] = pd.to_numeric(features[column], errors="coerce")
    numeric_cols = features.select_dtypes(include=["number"]).columns
    features[numeric_cols] = features[numeric_cols].astype(np.float32)

    return features, y.reset_index(drop=True), target_cfg, skipped
