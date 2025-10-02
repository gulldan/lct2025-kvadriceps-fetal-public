from pathlib import Path
from typing import Any, Dict

import pandas as pd
from catboost import CatBoostClassifier, CatBoostRegressor, Pool, cv


def build_catboost_params(
    target_cfg: Dict[str, Any],
    *,
    iterations: int,
    learning_rate: float,
    depth: int,
    seed: int,
    target: pd.Series,
) -> Dict[str, Any]:
    params: Dict[str, Any] = {
        "iterations": iterations,
        "learning_rate": learning_rate,
        "depth": depth,
        "random_seed": seed,
        "verbose": False,
        "early_stopping_rounds": 40,
    }

    if target_cfg["type"] == "classification":
        params["loss_function"] = "Logloss"
        params["eval_metric"] = "PRAUC"
        class_counts = target.value_counts()
        if len(class_counts) == 2 and all(class_counts > 0):
            weight = class_counts.iloc[0] / class_counts.iloc[1]
            params["class_weights"] = [1.0, float(weight)]
    else:
        params["loss_function"] = "RMSE"
        params["eval_metric"] = "RMSE"

    return params


def run_cross_validation(
    features: pd.DataFrame,
    target: pd.Series,
    params: Dict[str, Any],
    *,
    folds: int,
    seed: int,
    is_classification: bool,
) -> pd.DataFrame:
    pool = Pool(features, label=target)
    return cv(
        pool,
        params,
        fold_count=folds,
        shuffle=True,
        partition_random_seed=seed,
        stratified=is_classification,
    )


def fit_full_model(
    features: pd.DataFrame,
    target: pd.Series,
    params: Dict[str, Any],
    *,
    model_path: Path,
    is_classification: bool,
) -> None:
    model_params = params.copy()
    model_params.pop("early_stopping_rounds", None)

    pool = Pool(features, label=target)
    if is_classification:
        model = CatBoostClassifier(**model_params)
    else:
        model = CatBoostRegressor(**model_params)

    model.fit(pool, verbose=False)
    model_path.parent.mkdir(parents=True, exist_ok=True)
    model.save_model(model_path)

