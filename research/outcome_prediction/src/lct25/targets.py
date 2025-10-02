from typing import Any, Callable, Dict

import pandas as pd


LabelFunction = Callable[[pd.DataFrame], pd.Series]


TARGET_CONFIGS: Dict[str, Dict[str, Any]] = {
    "low_ph": {
        "type": "classification",
        "description": "Binary classification for pathological cord pH (< 7.1)",
        "label_fn": lambda df: (df["pH"] < 7.1).astype(int),
        "drop_columns": ["pH"],
    },
    "very_low_ph": {
        "type": "classification",
        "description": "Binary classification for severe acidosis (pH < 7.0)",
        "label_fn": lambda df: (df["pH"] < 7.0).astype(int),
        "drop_columns": ["pH"],
    },
    "apgar5_le7": {
        "type": "classification",
        "description": "Binary classification for 5 minute Apgar score ≤ 7",
        "label_fn": lambda df: (df["Apgar5"] <= 7).astype(int),
        "drop_columns": ["Apgar1", "Apgar5"],
    },
    "meconium": {
        "type": "classification",
        "description": "Binary classification for meconium presence",
        "label_fn": lambda df: df["Meconium"].astype(int),
        "drop_columns": ["Meconium"],
    },
    "ph_regression": {
        "type": "regression",
        "description": "Regression task predicting cord pH",
        "label_fn": lambda df: df["pH"],
        "drop_columns": ["pH"],
    },
}

