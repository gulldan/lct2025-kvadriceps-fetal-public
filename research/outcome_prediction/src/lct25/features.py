import numpy as np
import pandas as pd


def load_signal(csv_path: str) -> pd.DataFrame:
    return pd.read_csv(csv_path, usecols=["FHR", "UC"], dtype=float)


def _fill_small_gaps(values: np.ndarray, mask: np.ndarray, max_gap: int) -> np.ndarray | None:
    if not mask.any():
        return values
    if max_gap <= 0:
        return None
    series = pd.Series(values.astype(float))
    series = series.mask(mask)
    filled = series.interpolate(limit=max_gap, limit_direction="both", limit_area="inside")
    if filled.isna().any():
        return None
    return filled.to_numpy()


def window_generator(signal: pd.DataFrame, window: int, step: int, max_gap_samples: int = 0):
    fhr = signal["FHR"].to_numpy()
    uc = signal["UC"].to_numpy()
    n = len(signal)
    for start in range(0, n - window + 1, step):
        end = start + window
        fhr_slice = fhr[start:end]
        uc_slice = uc[start:end]

        if max_gap_samples > 0:
            fhr_clean = _fill_small_gaps(fhr_slice, fhr_slice <= 0, max_gap_samples)
            if fhr_clean is None:
                continue
            uc_clean = _fill_small_gaps(uc_slice, uc_slice < 0, max_gap_samples)
            if uc_clean is None:
                continue
            yield start, end, fhr_clean, uc_clean
        else:
            if (fhr_slice <= 0).any() or (uc_slice < 0).any():
                continue
            yield start, end, fhr_slice, uc_slice


def basic_stats(prefix: str, values: np.ndarray) -> dict[str, float]:
    return {
        f"{prefix}_mean": float(values.mean()),
        f"{prefix}_std": float(values.std(ddof=1)) if values.size > 1 else 0.0,
        f"{prefix}_min": float(values.min()),
        f"{prefix}_max": float(values.max()),
        f"{prefix}_p25": float(np.percentile(values, 25)),
        f"{prefix}_p75": float(np.percentile(values, 75)),
    }


def window_features(fhr: np.ndarray, uc: np.ndarray) -> dict[str, float]:
    feats = {}
    feats.update(basic_stats("fhr", fhr))
    feats.update(basic_stats("uc", uc))
    if fhr.size > 1:
        diff = np.diff(fhr)
        feats["fhr_diff_std"] = float(diff.std(ddof=1)) if diff.size > 1 else 0.0
        feats["fhr_diff_mean"] = float(diff.mean())
    else:
        feats["fhr_diff_std"] = 0.0
        feats["fhr_diff_mean"] = 0.0
    feats["fhr_uc_corr"] = float(np.corrcoef(fhr, uc)[0, 1]) if np.std(fhr) > 0 and np.std(uc) > 0 else 0.0
    return feats
