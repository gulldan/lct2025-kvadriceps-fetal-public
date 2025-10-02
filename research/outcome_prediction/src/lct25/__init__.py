from .pipeline import prepare_datasets
from .targets import TARGET_CONFIGS

try:
    from .training import build_catboost_params, run_cross_validation, fit_full_model
except ModuleNotFoundError as exc:  # pragma: no cover
    if exc.name != "catboost":
        raise

    def build_catboost_params(*_args, **_kwargs):
        raise ModuleNotFoundError("catboost package is required for training")

    def run_cross_validation(*_args, **_kwargs):
        raise ModuleNotFoundError("catboost package is required for training")

    def fit_full_model(*_args, **_kwargs):
        raise ModuleNotFoundError("catboost package is required for training")

__all__ = [
    "TARGET_CONFIGS",
    "prepare_datasets",
    "build_catboost_params",
    "run_cross_validation",
    "fit_full_model",
]
