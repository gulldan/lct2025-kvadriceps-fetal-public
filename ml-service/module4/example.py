"""
CTG (Cardiotocography) — продуктовый модуль детекции аномалий FHR/UC с полной аннотацией на графиках.

- Полный набор детекторов: бейзлайн; брадикардия/тахикардия/сдвиг бейзлайна; вариабельность (в т.ч. ZigZag/saltatory);
  акцелерации; децелерации (ранние/поздние/вариабельные, пролонгированные, ≥10 мин); рецидивирующие; синусоида/псевдосинусоида;
  артефакт материнской ЧСС; «cycling» сна/бодрствования; UC-аномалии: тахисистолия, гипертонус, кластеры/триплеты, MVU.
- Сводные классификаторы NICE и NICHD/ACOG.
- Визуализация: вся найденная аномалия отображается и подписывается. UC-панель тоже аннотирована (схватки, тахисистолия,
  гипертонус, кластеры, MVU). Перед графиком даны пояснения, что такое ленты NICE/ACOG.

Ключевые источники (для порогов/терминов):
- NICE NG229 (2022/2025): fetal monitoring in labour.
- NICHD Workshop (2008): номенклатура EFM (15×15/10×10; prolonged 2–<10 мин; синусоида 3–5 циклов/мин ≥20 мин).
- ACOG: интерпретация и управление; тахисистолия >5/10 мин усреднённо за 30 мин.
- AAFP (2020): обзор терминов и порогов.
- Tarvonen et al., 2021: ZigZag/saltatory (короткие/длительные эпизоды >25 bpm).
- Queensland IFS: complicated variable decelerations; синусоидальный vs псевдо-.
- BMC Pregnancy Childbirth 2019: артефакт MHR и безопасность.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, asdict
from typing import Optional, List, Tuple, Dict, Sequence, Iterable, Literal, Union

import numpy as np
import pandas as pd
from scipy import signal, ndimage
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
from matplotlib import patches as mpatches

import warnings
warnings.filterwarnings("ignore")

# =========================
# БАЗОВЫЕ СТРУКТУРЫ ДАННЫХ
# =========================

@dataclass(frozen=True)
class CTGSeries:
    """
    Контейнер для хранения временных рядов кардиотокограммы (КТГ).

    Этот объект является неизменяемым (frozen) и служит стандартной структурой
    для передачи данных КТГ между функциями анализа.

    Attributes:
        t (np.ndarray): Временная ось в секундах. Должна быть равномерной сеткой.
        fhr (np.ndarray): Ряд частоты сердечных сокращений плода (FHR) в ударах в минуту (уд/мин).
        uc (Optional[np.ndarray]): Ряд токограммы (сократительной активности матки).
            Может отсутствовать (None), если запись велась без токодатчика.
        fs (float): Частота дискретизации в Герцах (Гц).
        mhr (Optional[np.ndarray]): Ряд материнской частоты сердечных сокращений (MHR) в уд/мин.
            Используется для детекции артефактов, когда FHR ошибочно регистрирует MHR.
        uc_is_iupc (bool): Флаг, указывающий, является ли токограмма инвазивной (IUPC).
            True, если данные UC измерены в мм рт. ст., что необходимо для расчета
            единиц Монтевидео (MVU). По умолчанию False (внешняя токография).
    """
    t: np.ndarray
    fhr: np.ndarray
    uc: Optional[np.ndarray]
    fs: float
    mhr: Optional[np.ndarray] = None
    uc_is_iupc: bool = False


class CTGInputError(ValueError):
    """
    Специализированное исключение для ошибок валидации входных данных КТГ.

    Выбрасывается функцией `_ensure_inputs` при обнаружении проблем с
    консистентностью, форматом или значениями в объекте `CTGSeries`.
    """


def _ensure_inputs(ctg: CTGSeries) -> None:
    """
    Проверяет валидность и консистентность данных в объекте CTGSeries.

    Выполняет проверки на:
    - Положительную частоту дискретизации (fs).
    - Тип и размерность массивов (должны быть одномерными np.ndarray).
    - Совпадение длин всех предоставленных массивов (t, fhr, uc, mhr).
    - Конечность и строгое возрастание временной оси (t).
    - Равномерность временной сетки в соответствии с fs.

    Args:
        ctg (CTGSeries): Объект с данными КТГ для проверки.

    Raises:
        CTGInputError: Если какая-либо из проверок не пройдена.
    """
    if ctg.fs <= 0:
        raise CTGInputError("fs должен быть > 0.")
    for name, arr in (("t", ctg.t), ("fhr", ctg.fhr)):
        if not isinstance(arr, np.ndarray) or arr.ndim != 1:
            raise CTGInputError(f"{name} должен быть одномерным np.ndarray.")
    if ctg.uc is not None and (not isinstance(ctg.uc, np.ndarray) or ctg.uc.ndim != 1):
        raise CTGInputError("uc должен быть одномерным np.ndarray.")
    if ctg.mhr is not None and (not isinstance(ctg.mhr, np.ndarray) or ctg.mhr.ndim != 1):
        raise CTGInputError("mhr должен быть одномерным np.ndarray.")
    if ctg.t.size != ctg.fhr.size or (ctg.uc is not None and ctg.uc.size != ctg.t.size) or (ctg.mhr is not None and ctg.mhr.size != ctg.t.size):
        raise CTGInputError("Размерности t, fhr, (uc), (mhr) должны совпадать.")
    if not np.all(np.isfinite(ctg.t)) or not np.all(np.diff(ctg.t) > 0):
        raise CTGInputError("t должен быть конечным и строго возрастающим.")
    # равномерность
    step = 1.0 / ctg.fs
    if np.max(np.abs(np.diff(ctg.t) - step)) > step * 1e-3:
        raise CTGInputError("t неравномерен относительно fs; выполните ресемплинг.")

# ===========
# УТИЛИТЫ
# ===========

def seconds_to_samples(sec: float, fs: float) -> int:
    """
    Конвертирует время в секундах в количество отсчетов (сэмплов).

    Args:
        sec (float): Длительность в секундах.
        fs (float): Частота дискретизации в Гц.

    Returns:
        int: Соответствующее количество отсчетов, округленное до ближайшего целого.
    """
    return int(round(sec * fs))

def smooth_median(y: np.ndarray, fs: float, win_s: float = 3.0) -> np.ndarray:
    """
    Сглаживает временной ряд с помощью медианного фильтра.

    Args:
        y (np.ndarray): Входной одномерный массив.
        fs (float): Частота дискретизации в Гц.
        win_s (float): Ширина окна фильтра в секундах.

    Returns:
        np.ndarray: Сглаженный массив той же длины, что и входной.
    """
    k = max(1, seconds_to_samples(win_s, fs) | 1)
    return ndimage.median_filter(y, size=k, mode="nearest")

def label_segments(mask: np.ndarray) -> List[Tuple[int, int]]:
    """
    Находит непрерывные сегменты (блоки) `True` в булевой маске.

    Args:
        mask (np.ndarray): Одномерный булев массив.

    Returns:
        List[Tuple[int, int]]: Список кортежей, где каждый кортеж (start, end)
                               представляет собой полуинтервал [start, end)
                               индексов непрерывного сегмента.
    """
    labeled, nlab = ndimage.label(mask.astype(np.uint8))
    segs: List[Tuple[int, int]] = []
    for lab in range(1, nlab + 1):
        idx = np.flatnonzero(labeled == lab)
        if idx.size:
            segs.append((int(idx[0]), int(idx[-1]) + 1))
    return segs

def merge_segments(segs: Iterable[Tuple[int, int]], max_gap: int = 0) -> List[Tuple[int, int]]:
    """
    Объединяет перекрывающиеся или близко расположенные сегменты.

    Args:
        segs (Iterable[Tuple[int, int]]): Исходный список сегментов (start, end).
        max_gap (int): Максимальный допустимый разрыв между сегментами (в отсчетах),
                       при котором они будут объединены.

    Returns:
        List[Tuple[int, int]]: Список объединенных сегментов, отсортированный по началу.
    """
    items = sorted(segs)
    if not items:
        return []
    merged: List[List[int]] = [[items[0][0], items[0][1]]]
    for s, e in items[1:]:
        if s - merged[-1][1] <= max_gap:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    return [(int(s), int(e)) for s, e in merged]

def mask_from_segments(n: int, segs: Iterable[Tuple[int, int]]) -> np.ndarray:
    """
    Создает булеву маску заданной длины на основе списка сегментов.

    Args:
        n (int): Длина создаваемой маски.
        segs (Iterable[Tuple[int, int]]): Список сегментов (start, end),
                                          где нужно установить значение `True`.

    Returns:
        np.ndarray: Булева маска длины `n`.
    """
    m = np.zeros(n, dtype=bool);  [m.__setitem__(slice(s, e), True) for s, e in segs];  return m

def grow_segments(segs: Iterable[Tuple[int, int]], n: int, pad: int) -> List[Tuple[int, int]]:
    """
    Расширяет каждый сегмент на заданное количество отсчетов в обе стороны.

    После расширения смежные или перекрывающиеся сегменты объединяются.

    Args:
        segs (Iterable[Tuple[int, int]]): Исходный список сегментов.
        n (int): Общая длина сигнала (для ограничения границ).
        pad (int): Количество отсчетов для добавления с каждой стороны сегмента.

    Returns:
        List[Tuple[int, int]]: Список расширенных и объединенных сегментов.
    """
    out: List[Tuple[int, int]] = []
    for s, e in segs: out.append((max(0, s - pad), min(n, e + pad)))
    return merge_segments(out)

# ========================
# UC: СХВАТКИ И ТОНУС
# ========================

def detect_uc_segments(
    ctg: CTGSeries,
    min_distance_s: float = 90.0,
    min_width_s: float = 45.0,
    prominence: float = 1.0,
    smooth_sigma_s: float = 2.0,
) -> List[Tuple[int, int]]:
    """
    Детектирует сегменты схваток по сигналу токограммы (UC).

    Метод основан на поиске пиков в сглаженном сигнале UC. Используются
    параметры для фильтрации пиков по их высоте (prominence), ширине и
    расстоянию между ними.

    Args:
        ctg (CTGSeries): Данные КТГ, содержащие `uc` ряд.
        min_distance_s (float): Минимальное расстояние между пиками схваток в секундах.
        min_width_s (float): Минимальная ширина схватки на половине высоты в секундах.
        prominence (float): Минимальная относительная высота пика (prominence).
        smooth_sigma_s (float): Сигма Гауссова фильтра для сглаживания UC в секундах.

    Returns:
        List[Tuple[int, int]]: Список сегментов схваток в формате (start_index, end_index).
    """
    _ensure_inputs(ctg)
    if ctg.uc is None:
        return []
    # легкое сглаживание, чтобы стабилизировать prominence между пациентами
    sigma = max(0.5, smooth_sigma_s * ctg.fs)
    uc_sm = ndimage.gaussian_filter1d(ctg.uc.astype(float), sigma=sigma, mode="nearest")
    distance = seconds_to_samples(min_distance_s, ctg.fs)
    width = seconds_to_samples(min_width_s, ctg.fs)
    peaks, props = signal.find_peaks(uc_sm, distance=distance, prominence=prominence, width=width)
    segs: List[Tuple[int, int]] = []
    for i in range(peaks.size):
        l = int(props["left_ips"][i]); r = int(props["right_ips"][i])
        segs.append((max(0, l), min(ctg.uc.size, r)))
    return segs

def tachysystole_table(
    ctg: CTGSeries,
    uc_segments: Sequence[Tuple[int, int]],
    window_s: float = 600.0,
    step_s: float = 60.0,
) -> pd.DataFrame:
    """
    Определяет наличие тахисистолии по критериям ACOG и NICE.

    - ACOG: >5 схваток за 10 минут, усредненно за 30-минутный период.
    - NICE: ≥5 схваток в любом 10-минутном интервале.

    Расчет производится в скользящем окне.

    Args:
        ctg (CTGSeries): Данные КТГ.
        uc_segments (Sequence[Tuple[int, int]]): Список сегментов схваток.
        window_s (float): Ширина окна для подсчета схваток (10 мин = 600 с).
        step_s (float): Шаг скользящего окна в секундах.

    Returns:
        pd.DataFrame: Таблица с результатами, содержащая для каждого окна:
                      - start_s, end_s: временные границы окна.
                      - contractions: количество схваток в окне.
                      - rolling_mean_30m: скользящее среднее числа схваток за 30 мин.
                      - tachysystole_acog: флаг тахисистолии по ACOG.
                      - tachysystole_nice: флаг тахисистолии по NICE.
    """
    _ensure_inputs(ctg)
    if not uc_segments:
        return pd.DataFrame({"start_s": [], "end_s": [], "contractions": [], "rolling_mean_30m": [], "tachysystole_acog": [], "tachysystole_nice": []})
    ts = np.arange(ctg.t[0], ctg.t[-1] - window_s + 1e-9, step_s)
    counts: List[int] = []
    for start in ts:
        end = start + window_s
        cnt = sum(1 for us, ue in uc_segments if not (ctg.t[ue - 1] <= start or ctg.t[us] >= end))
        counts.append(cnt)
    df = pd.DataFrame({"start_s": ts, "end_s": ts + window_s, "contractions": counts})
    k = max(1, int(round(30*60.0 / step_s)))
    df["rolling_mean_30m"] = df["contractions"].rolling(k, min_periods=k).mean()
    df["tachysystole_acog"] = df["rolling_mean_30m"] > 5.0
    df["tachysystole_nice"] = df["contractions"] >= 5
    return df

def hypertonus_from_uc(ctg: CTGSeries, uc_segments: Sequence[Tuple[int, int]], min_contraction_s: float = 120.0) -> pd.DataFrame:
    """
    Детектирует гипертонус матки как схватки длительностью ≥ 2 минут.

    Это эвристический подход, применимый для внешней токографии.

    Args:
        ctg (CTGSeries): Данные КТГ.
        uc_segments (Sequence[Tuple[int, int]]): Список сегментов схваток.
        min_contraction_s (float): Минимальная длительность схватки в секундах
                                   для классификации как гипертонус.

    Returns:
        pd.DataFrame: Таблица с эпизодами гипертонуса.
    """
    _ensure_inputs(ctg)
    rows: List[Dict[str, Union[str, float]]] = []
    for us, ue in uc_segments:
        dur = ctg.t[ue - 1] - ctg.t[us]
        if dur >= min_contraction_s:
            rows.append({"start_s": float(ctg.t[us]), "end_s": float(ctg.t[ue - 1]), "dur_s": float(dur), "type": "hypertonus"})
    return pd.DataFrame(rows)

def cluster_triplet_contractions(ctg: CTGSeries, uc_segments: Sequence[Tuple[int, int]], max_gap_s: float = 30.0) -> pd.DataFrame:
    """
    Находит кластерные или триплетные схватки.

    Это группы из 2 или 3 схваток, идущих подряд с коротким интервалом,
    указывающим на неполное восстановление базального тонуса матки.

    Args:
        ctg (CTGSeries): Данные КТГ.
        uc_segments (Sequence[Tuple[int, int]]): Список сегментов схваток.
        max_gap_s (float): Максимальный интервал в секундах между схватками
                           для их объединения в кластер.

    Returns:
        pd.DataFrame: Таблица с кластерами схваток.
    """
    _ensure_inputs(ctg)
    if not uc_segments:
        return pd.DataFrame(columns=["start_s", "end_s", "n"])
    groups = []
    cur = [uc_segments[0]]
    for seg in uc_segments[1:]:
        gap = ctg.t[seg[0]] - ctg.t[cur[-1][1] - 1]
        if gap <= max_gap_s:
            cur.append(seg)
        else:
            if 2 <= len(cur) <= 3:
                groups.append(cur)
            cur = [seg]
    if 2 <= len(cur) <= 3:
        groups.append(cur)
    rows = []
    for g in groups:
        s = g[0][0]; e = g[-1][1]
        rows.append({"start_s": float(ctg.t[s]), "end_s": float(ctg.t[e-1]), "n": len(g)})
    return pd.DataFrame(rows)

def montevideo_units(ctg: CTGSeries, window_s: float = 600.0, step_s: float = 60.0) -> pd.DataFrame:
    """
    Рассчитывает единицы Монтевидео (MVU) в скользящем 10-минутном окне.

    MVU — это мера сократительной активности матки, требующая инвазивного
    измерения давления (IUPC) в мм рт. ст. Значения >200–250 MVU
    считаются адекватной активностью.

    Args:
        ctg (CTGSeries): Данные КТГ. `uc_is_iupc` должно быть True.
        window_s (float): Ширина окна для расчета (10 мин = 600 с).
        step_s (float): Шаг скользящего окна в секундах.

    Returns:
        pd.DataFrame: Таблица со значениями MVU для каждого окна. Если UC не
                      является IUPC, возвращает пустой DataFrame.
    """
    _ensure_inputs(ctg)
    if ctg.uc is None or not ctg.uc_is_iupc:
        return pd.DataFrame(columns=["start_s", "end_s", "mvu"])
    win = seconds_to_samples(window_s, ctg.fs)
    step = seconds_to_samples(step_s, ctg.fs)
    baseline_tone = np.percentile(ctg.uc, 10)
    rows: List[Dict[str, float]] = []
    for s in range(0, max(1, ctg.uc.size - win + 1), step):
        e = s + win
        seg = np.maximum(ctg.uc[s:e] - baseline_tone, 0.0)
        mvu = float(np.trapz(seg, dx=1.0 / ctg.fs) / 60.0)
        rows.append({"start_s": float(ctg.t[s]), "end_s": float(ctg.t[e - 1]), "mvu": mvu})
    return pd.DataFrame(rows)

# ==================
# БЕЙЗЛАЙН (NICE)
# ==================

def estimate_baseline(
    ctg: CTGSeries,
    acc_segments: Optional[Sequence[Tuple[int, int]]] = None,
    dec_segments: Optional[Sequence[Tuple[int, int]]] = None,
    uc_segments: Optional[Sequence[Tuple[int, int]]] = None,
    mask_pad_s: float = 20.0,
    round_to_5bpm: bool = True,
) -> np.ndarray:
    """
    Оценивает базальную линию FHR согласно рекомендациям NICE.

    Оценка производится на "стабильных" участках записи, исключая
    акцелерации, децелерации и периоды схваток с небольшими отступами.
    Используется низкочастотная фильтрация для получения плавной линии.

    Args:
        ctg (CTGSeries): Данные КТГ.
        acc_segments (Optional[...]): Сегменты акцелераций для исключения.
        dec_segments (Optional[...]): Сегменты децелераций для исключения.
        uc_segments (Optional[...]): Сегменты схваток для исключения.
        mask_pad_s (float): Отступ в секундах для расширения масок исключения.
        round_to_5bpm (bool): Если True, округляет результат до ближайших 5 уд/мин.

    Returns:
        np.ndarray: Оцененный ряд базальной линии FHR.
    """
    _ensure_inputs(ctg)
    y = smooth_median(ctg.fhr.astype(float), ctg.fs, win_s=3.0)
    n = y.size
    bad = np.zeros(n, dtype=bool)
    pad = seconds_to_samples(mask_pad_s, ctg.fs)
    for segs in (acc_segments, dec_segments, uc_segments):
        if segs:
            bad |= mask_from_segments(n, grow_segments(segs, n, pad))
    good = np.isfinite(y) & (~bad)
    numtaps = max(31, (seconds_to_samples(30.0, ctg.fs) | 1))
    if n <= 3 * numtaps + 1:
        base0 = y.copy()
    else:
        b = signal.firwin(numtaps=numtaps, cutoff=0.005, fs=ctg.fs)
        base0 = signal.filtfilt(b, [1.0], y, padlen=min(3 * len(b), n - 1))
    base0[~good] = np.nan
    baseline = np.interp(ctg.t, ctg.t[np.isfinite(base0)], base0[np.isfinite(base0)]) if np.any(np.isfinite(base0)) else y
    if round_to_5bpm:
        baseline = np.round(baseline / 5.0) * 5.0
    return baseline

def baseline_category_nice(bpm: float) -> Literal["white", "amber", "red"]:
    """
    Классифицирует значение базальной линии по цветовой шкале NICE.

    - white (норма): 110–160 уд/мин.
    - amber (подозрительно): 100–109 уд/мин.
    - red (патологично): <100 или >160 уд/мин.

    Args:
        bpm (float): Значение базальной линии в уд/мин.

    Returns:
        Literal["white", "amber", "red"]: Категория по NICE.
    """
    if 110 <= bpm <= 160: return "white"
    if bpm < 100 or bpm > 160: return "red"
    return "amber"

def baseline_windows(ctg: CTGSeries, baseline: np.ndarray, window_s: float = 600.0, step_s: float = 60.0) -> pd.DataFrame:
    """
    Анализирует базальную линию в скользящих окнах.

    Для каждого окна рассчитывает медианное значение базальной линии и
    присваивает ему категорию по NICE.

    Args:
        ctg (CTGSeries): Данные КТГ.
        baseline (np.ndarray): Рассчитанный ряд базальной линии.
        window_s (float): Ширина окна в секундах.
        step_s (float): Шаг скользящего окна в секундах.

    Returns:
        pd.DataFrame: Таблица с анализом по окнам.
    """
    _ensure_inputs(ctg)
    n = baseline.size
    win = seconds_to_samples(window_s, ctg.fs)
    step = seconds_to_samples(step_s, ctg.fs)
    rows: List[Dict[str, Union[str, float]]] = []
    for s in range(0, max(0, n - win + 1), step):
        e = s + win
        bmed = float(np.nanmedian(baseline[s:e]))
        rows.append({"start_s": float(ctg.t[s]), "end_s": float(ctg.t[e - 1]), "baseline_bpm": bmed, "label": baseline_category_nice(bmed)})
    return pd.DataFrame(rows)

def baseline_shift_events(ctg: CTGSeries, baseline: np.ndarray, compare_window_s: float = 3600.0, delta_bpm: float = 20.0, step_s: float = 60.0) -> pd.DataFrame:
    """
    Детектирует значительные сдвиги базальной линии.

    Сдвиг регистрируется, если медианное значение базальной линии в двух
    соседних окнах (например, часовых) отличается более чем на `delta_bpm`.

    Args:
        ctg (CTGSeries): Данные КТГ.
        baseline (np.ndarray): Рассчитанный ряд базальной линии.
        compare_window_s (float): Ширина окна для сравнения в секундах.
        delta_bpm (float): Порог изменения ЧСС для регистрации сдвига.
        step_s (float): Шаг, с которым окна перемещаются для сравнения.

    Returns:
        pd.DataFrame: Таблица с обнаруженными сдвигами базальной линии.
    """
    _ensure_inputs(ctg)
    win = seconds_to_samples(compare_window_s, ctg.fs)
    step = seconds_to_samples(step_s, ctg.fs)
    if win <= 0 or win > baseline.size:
        return pd.DataFrame(columns=["start_s", "end_s", "delta_bpm"])
    segs = []
    for i in range(win, baseline.size, step):
        prev = np.nanmedian(baseline[i - win:i])
        cur = np.nanmedian(baseline[i:min(i + win, baseline.size)])
        if np.isfinite(prev) and np.isfinite(cur) and abs(cur - prev) >= delta_bpm:
            segs.append((i, min(i + step, baseline.size)))
    segs = merge_segments(segs, max_gap=step)
    rows = []
    for s, e in segs:
        prev = np.nanmedian(baseline[max(0, s - win):s])
        cur = np.nanmedian(baseline[e:min(e + win, baseline.size)])
        if np.isfinite(prev) and np.isfinite(cur):
            rows.append({"start_s": float(ctg.t[s]), "end_s": float(ctg.t[e-1]), "delta_bpm": float(cur - prev)})
    return pd.DataFrame(rows)

# ==========================
# АКЦЕЛЕРАЦИИ (NICHD/ACOG)
# ==========================

@dataclass(frozen=True)
class Acceleration:
    """
    Структура для хранения информации об одной акцелерации FHR.

    Attributes:
        start_s (float): Время начала в секундах.
        end_s (float): Время окончания в секундах.
        dur_s (float): Длительность в секундах.
        amp_bpm (float): Амплитуда (максимальное отклонение от бейзлайна) в уд/мин.
        prolonged (bool): True, если акцелерация пролонгированная (2-10 мин).
        onset_to_peak_s (float): Время от начала до пика в секундах.
    """
    start_s: float
    end_s: float
    dur_s: float
    amp_bpm: float
    prolonged: bool
    onset_to_peak_s: float

def detect_accelerations(ctg: CTGSeries, baseline: np.ndarray, ga_weeks: Optional[float] = 39.0, use_slope_filter: bool = False) -> List[Acceleration]:
    """
    Детектирует акцелерации FHR по критериям NICHD/ACOG.

    Критерии зависят от гестационного возраста (GA):
    - GA ≥ 32 недели: подъем ≥15 уд/мин длительностью ≥15 секунд.
    - GA < 32 недели: подъем ≥10 уд/мин длительностью ≥10 секунд.
    - Пролонгированная акцелерация: длительность от 2 до 10 минут.
    - Эпизод ≥10 минут считается сменой базальной линии.

    Args:
        ctg (CTGSeries): Данные КТГ.
        baseline (np.ndarray): Рассчитанный ряд базальной линии.
        ga_weeks (Optional[float]): Гестационный возраст в неделях.
        use_slope_filter (bool): Использовать ли фильтр по скорости нарастания
                                 (исторически для децелераций, по умолчанию выключен).

    Returns:
        List[Acceleration]: Список найденных акцелераций.
    """
    _ensure_inputs(ctg)
    dev = ctg.fhr.astype(float) - baseline.astype(float)
    amp_thr = 15.0 if (ga_weeks is None or ga_weeks >= 32.0) else 10.0
    dur_min = 15.0 if (ga_weeks is None or ga_weeks >= 32.0) else 10.0
    mask = dev >= amp_thr
    segs = label_segments(mask)
    out: List[Acceleration] = []
    for s, e in segs:
        start = ctg.t[s]; end = ctg.t[e - 1]; dur = end - start
        if dur < dur_min or dur >= 600.0:
            continue
        loc = s + int(np.argmax(dev[s:e])); onset_to_peak = ctg.t[loc] - start
        if (not use_slope_filter) or (onset_to_peak <= 30.0):
            amp = float(np.max(dev[s:e]))
            out.append(Acceleration(float(start), float(end), float(dur), amp, dur >= 120.0, float(onset_to_peak)))
    return out

# =====================
# ДЕЦЕЛЕРАЦИИ (NICE)
# =====================

@dataclass(frozen=True)
class Deceleration:
    """
    Структура для хранения информации об одной децелерации FHR.

    Attributes:
        start_s (float): Время начала в секундах.
        end_s (float): Время окончания в секундах.
        dur_s (float): Длительность в секундах.
        amp_bpm (float): Амплитуда (глубина, макс. падение от бейзлайна) в уд/мин.
        onset_to_nadir_s (float): Время от начала до надира (дна) в секундах.
        cls (Literal[...]): Классификация: 'early', 'late', 'variable', 'undetermined'.
        prolonged (bool): True, если децелерация пролонгированная (2-10 мин).
        baseline_change (bool): True, если длительность ≥10 мин (смена бейзлайна).
        tda_area_bpm_s (float): Площадь децелерации (Total Deceleration Area).
        overshoot_bpm (float): Амплитуда последующего "выброса" (overshoot) в уд/мин.
        slow_return_s (float): Длительность медленного возврата к бейзлайну в секундах.
    """
    start_s: float
    end_s: float
    dur_s: float
    amp_bpm: float
    onset_to_nadir_s: float
    cls: Literal["early", "late", "variable", "undetermined"]
    prolonged: bool
    baseline_change: bool
    tda_area_bpm_s: float
    overshoot_bpm: float
    slow_return_s: float

def detect_decelerations(ctg: CTGSeries, baseline: np.ndarray, uc_segments: Optional[Sequence[Tuple[int, int]]] = None) -> List[Deceleration]:
    """
    Детектирует и классифицирует децелерации FHR.

    - Общие критерии: падение >15 уд/мин на ≥15 секунд.
    - Пролонгированная: 2–10 минут.
    - Смена бейзлайна: ≥10 минут.
    - Классификация (early/late/variable) основана на времени относительно
      схватки (UC) и скорости падения FHR.

    Args:
        ctg (CTGSeries): Данные КТГ.
        baseline (np.ndarray): Рассчитанный ряд базальной линии.
        uc_segments (Optional[...]): Сегменты схваток для классификации.

    Returns:
        List[Deceleration]: Список найденных и классифицированных децелераций.
    """
    _ensure_inputs(ctg)
    dev = ctg.fhr.astype(float) - baseline.astype(float)
    mask = dev <= -15.0
    segs = label_segments(mask)
    uc = ctg.uc if ctg.uc is not None else np.zeros_like(ctg.fhr)
    uc_segs = list(uc_segments) if uc_segments else []
    out: List[Deceleration] = []

    for s, e in segs:
        start = ctg.t[s]; end = ctg.t[e - 1]; dur = end - start
        if dur < 15.0:
            continue
        sl = slice(s, e)
        min_dev = float(np.min(dev[sl])); amp = abs(min_dev)
        nadir_i = s + int(np.argmin(dev[sl])); onset_to_nadir = ctg.t[nadir_i] - start
        gradual = onset_to_nadir >= 30.0

        post_e = min(ctg.fhr.size, e + seconds_to_samples(30.0, ctg.fs))
        overshoot = float(np.max(ctg.fhr[e:post_e] - baseline[e:post_e])) if post_e > e else 0.0

        post_search = min(ctg.fhr.size, e + seconds_to_samples(30.0, ctg.fs))
        ret_idx = post_search - 1
        for i in range(nadir_i, post_search):
            if abs(dev[i]) < 5.0:
                ret_idx = i; break
        slow_return = float(ctg.t[ret_idx] - ctg.t[nadir_i])

        dec_cls: Literal["early", "late", "variable", "undetermined"] = "undetermined"
        overlap = None
        for us, ue in uc_segs:
            if not (ue <= s or us >= e):
                overlap = (us, ue); break
        if overlap is not None:
            us, ue = overlap
            peak_i = us + int(np.argmax(uc[us:ue])); peak_t = ctg.t[peak_i]
            nadir_t = ctg.t[nadir_i]; end_uc_t = ctg.t[ue - 1]
            if not gradual:
                dec_cls = "variable"
            else:
                if abs(nadir_t - peak_t) <= 10.0:
                    dec_cls = "early"
                elif (nadir_t > peak_t) and (end > end_uc_t):
                    dec_cls = "late"
                else:
                    dec_cls = "variable"
        else:
            dec_cls = "variable" if not gradual else "undetermined"

        prolonged = (120.0 <= dur < 600.0)
        baseline_change = (dur >= 600.0)
        tda = float(np.trapz(-np.minimum(dev[sl], 0.0), ctg.t[sl]))

        out.append(Deceleration(float(start), float(end), float(dur), float(amp), float(onset_to_nadir),
                                dec_cls, prolonged, baseline_change, tda, overshoot, slow_return))
    return out

def repetitive_fraction(decels: Sequence[Deceleration], uc_segments: Sequence[Tuple[int, int]], t: np.ndarray) -> float:
    """
    Рассчитывает долю схваток, сопровождающихся децелерациями.

    Если доля > 50%, децелерации считаются рецидивирующими (recurrent/repetitive).

    Args:
        decels (Sequence[Deceleration]): Список децелераций.
        uc_segments (Sequence[Tuple[int, int]]): Список схваток.
        t (np.ndarray): Временная ось.

    Returns:
        float: Доля от 0.0 до 1.0.
    """
    if not uc_segments:
        return 0.0
    flags = []
    for us, ue in uc_segments:
        ut0, ut1 = t[us], t[ue - 1]
        flags.append(any((d.start_s < ut1) and (d.end_s > ut0) for d in decels))
    return float(sum(flags)) / float(len(flags))

def complicated_variable_flags(decels: Sequence[Deceleration]) -> pd.DataFrame:
    """
    Определяет флаги "осложненных" вариабельных децелераций.

    Проверяет наличие таких признаков, как медленный возврат к бейзлайну,
    overshoot, большая глубина или длительность.

    Args:
        decels (Sequence[Deceleration]): Список децелераций.

    Returns:
        pd.DataFrame: Таблица с флагами осложнений для каждой вариабельной децелерации.
    """
    rows: List[Dict[str, Union[float, bool]]] = []
    for d in decels:
        if d.cls != "variable": continue
        rows.append({
            "start_s": d.start_s, "end_s": d.end_s, "dur_s": d.dur_s, "amp_bpm": d.amp_bpm,
            "tda": d.tda_area_bpm_s,
            "slow_return_flag": d.slow_return_s > 20.0,
            "overshoot_flag": d.overshoot_bpm > 10.0,
            "long_flag": d.dur_s > 60.0,
            "deep_flag": d.amp_bpm > 45.0,  # умеренный флаг пониже 60
        })
    return pd.DataFrame(rows)

# =======================
# ВАРИАБЕЛЬНОСТЬ (NICE)
# =======================

@dataclass(frozen=True)
class MinuteVariability:
    """
    Структура для хранения оценки вариабельности за одну минуту.

    Attributes:
        start_s (float): Время начала минутного окна в секундах.
        end_s (float): Время окончания окна в секундах.
        var_bpm (float): Значение вариабельности (max-min) в уд/мин.
    """
    start_s: float
    end_s: float
    var_bpm: float

def minute_variability(
    ctg: CTGSeries,
    uc_segments: Optional[Sequence[Tuple[int, int]]] = None,
    acc_segments: Optional[Sequence[Tuple[int, int]]] = None,
    dec_segments: Optional[Sequence[Tuple[int, int]]] = None,
    skip_frac_threshold: float = 0.2,
    pad_s: float = 10.0,
) -> List[MinuteVariability]:
    """
    Рассчитывает поминутную вариабельность FHR.

    Вариабельность оценивается как разница между максимумом и минимумом FHR
    в каждом минутном окне. Расчет производится на участках, свободных от
    акцелераций, децелераций и схваток.

    Args:
        ctg (CTGSeries): Данные КТГ.
        uc_segments (Optional[...]): Сегменты схваток для исключения.
        acc_segments (Optional[...]): Сегменты акцелераций для исключения.
        dec_segments (Optional[...]): Сегменты децелераций для исключения.
        skip_frac_threshold (float): Доля "плохих" данных в окне, при которой
                                     расчет вариабельности пропускается.
        pad_s (float): Отступ в секундах для расширения масок исключения.

    Returns:
        List[MinuteVariability]: Список объектов с оценкой вариабельности для каждой минуты.
    """
    _ensure_inputs(ctg)
    y = smooth_median(ctg.fhr.astype(float), ctg.fs, win_s=3.0)
    n = y.size
    bad = np.zeros(n, dtype=bool)
    pad = seconds_to_samples(pad_s, ctg.fs)
    for segs in (uc_segments, acc_segments, dec_segments):
        if segs:
            bad |= mask_from_segments(n, grow_segments(segs, n, pad))
    win = seconds_to_samples(60.0, ctg.fs); step = win
    out: List[MinuteVariability] = []
    for s in range(0, max(0, n - win + 1), step):
        e = s + win
        if bad[s:e].mean() > skip_frac_threshold:
            out.append(MinuteVariability(float(ctg.t[s]), float(ctg.t[e - 1]), float("nan")))
        else:
            seg = y[s:e]
            out.append(MinuteVariability(float(ctg.t[s]), float(ctg.t[e - 1]), float(np.nanmax(seg) - np.nanmin(seg))))
    return out

@dataclass(frozen=True)
class VariabilityEpisode:
    """
    Структура для хранения эпизода аномальной вариабельности.

    Attributes:
        start_s (float): Время начала эпизода в секундах.
        end_s (float): Время окончания эпизода в секундах.
        dur_s (float): Длительность эпизода в секундах.
        label (Literal["low_var", "high_var"]): Тип эпизода ('low_var' < 5 уд/мин,
                                                     'high_var' > 25 уд/мин).
    """
    start_s: float
    end_s: float
    dur_s: float
    label: Literal["low_var", "high_var"]

def variability_episodes(minute_vars: Sequence[MinuteVariability], low_thr_bpm: float = 5.0, high_thr_bpm: float = 25.0) -> List[VariabilityEpisode]:
    """
    Объединяет смежные минуты с аномальной вариабельностью в длительные эпизоды.

    Args:
        minute_vars (Sequence[MinuteVariability]): Список поминутных оценок вариабельности.
        low_thr_bpm (float): Порог для низкой вариабельности (<).
        high_thr_bpm (float): Порог для высокой вариабельности (>).

    Returns:
        List[VariabilityEpisode]: Список эпизодов низкой и высокой вариабельности.
    """
    is_low = np.array([np.isfinite(mv.var_bpm) and mv.var_bpm < low_thr_bpm for mv in minute_vars])
    is_high = np.array([np.isfinite(mv.var_bpm) and mv.var_bpm > high_thr_bpm for mv in minute_vars])
    out: List[VariabilityEpisode] = []
    for mask, label in [(is_low, "low_var"), (is_high, "high_var")]:
        for s, e in label_segments(mask):
            st = minute_vars[s].start_s; en = minute_vars[e - 1].end_s
            out.append(VariabilityEpisode(st, en, en - st, label))
    return out

# ==================================
# СИНУСОИДА, ZIGZAG, SALTATORY
# ==================================

@dataclass(frozen=True)
class SinusoidalEpisode:
    """
    Структура для хранения эпизода синусоидального паттерна.

    Attributes:
        start_s (float): Время начала эпизода в секундах.
        end_s (float): Время окончания эпизода в секундах.
        dur_s (float): Длительность эпизода в секундах.
        amp_half_bpm (float): Половина амплитуды (от бейзлайна до пика) в уд/мин.
    """
    start_s: float
    end_s: float
    dur_s: float
    amp_half_bpm: float

def detect_sinusoidal(ctg: CTGSeries, baseline: np.ndarray, band: Tuple[float, float] = (0.05, 0.09), min_dur_s: float = 1200.0) -> List[SinusoidalEpisode]:
    """
    Детектирует синусоидальный паттерн FHR.

    Критерии:
    - Частота: 3–5 циклов в минуту (0.05–0.09 Гц).
    - Амплитуда: ≥10 уд/мин (peak-to-peak).
    - Длительность: ≥20 минут.
    - Отсутствие акцелераций/децелераций.

    Метод использует полосовую фильтрацию для выделения сигнала в нужной
    частотной полосе.

    Args:
        ctg (CTGSeries): Данные КТГ.
        baseline (np.ndarray): Рассчитанный ряд базальной линии.
        band (Tuple[float, float]): Частотный диапазон в Гц для поиска синусоиды.
        min_dur_s (float): Минимальная длительность эпизода в секундах.

    Returns:
        List[SinusoidalEpisode]: Список найденных синусоидальных эпизодов.
    """
    _ensure_inputs(ctg)
    y = ctg.fhr.astype(float) - baseline.astype(float)
    min_needed = seconds_to_samples(5*60.0, ctg.fs)
    if y.size < min_needed:
        return []
    sos = signal.iirfilter(4, band, rs=40, btype="bandpass", ftype="cheby2", fs=ctg.fs, output="sos")
    banded = signal.sosfiltfilt(sos, y)
    win = seconds_to_samples(60.0, ctg.fs); step = seconds_to_samples(30.0, ctg.fs)
    cands: List[Tuple[int, int]] = []
    i = 0
    while i + win <= y.size:
        sl = slice(i, i + win)
        amp_pp = float(np.nanmax(banded[sl]) - np.nanmin(banded[sl]))
        has_big_ev = float(np.nanmax(np.abs(y[sl]))) > 30.0
        if amp_pp / 2.0 >= 10.0 and not has_big_ev:
            cands.append((i, i + win))
        i += step
    merged = merge_segments(cands, max_gap=seconds_to_samples(10.0, ctg.fs))
    out: List[SinusoidalEpisode] = []
    for s, e in merged:
        dur = ctg.t[e - 1] - ctg.t[s]
        if dur >= min_dur_s:
            amp_half = float((np.max(banded[s:e]) - np.min(banded[s:e])) / 2.0)
            out.append(SinusoidalEpisode(float(ctg.t[s]), float(ctg.t[e - 1]), float(dur), amp_half))
    return out

@dataclass(frozen=True)
class HighVarEpisode:
    """
    Структура для хранения эпизода очень высокой вариабельности (>25 уд/мин).

    Attributes:
        start_s (float): Время начала эпизода в секундах.
        end_s (float): Время окончания эпизода в секундах.
        dur_s (float): Длительность эпизода в секундах.
        label (Literal[...]): Классификация по длительности: 'marked_short' (<1 мин),
                              'ZigZag' (1-30 мин), 'saltatory' (>30 мин).
    """
    start_s: float
    end_s: float
    dur_s: float
    label: Literal["marked_short", "ZigZag", "saltatory"]

def detect_high_variability(minute_vars: Sequence[MinuteVariability]) -> List[HighVarEpisode]:
    """
    Детектирует и классифицирует эпизоды очень высокой вариабельности (>25 уд/мин).

    Классификация по длительности:
    - < 1 мин: 'marked_short' (кратковременно выраженная).
    - 1–30 мин: 'ZigZag'.
    - > 30 мин: 'saltatory' (скачущий).

    Args:
        minute_vars (Sequence[MinuteVariability]): Список поминутных оценок вариабельности.

    Returns:
        List[HighVarEpisode]: Список классифицированных эпизодов высокой вариабельности.
    """
    out: List[HighVarEpisode] = []
    is_high = np.array([np.isfinite(mv.var_bpm) and mv.var_bpm > 25.0 for mv in minute_vars])
    for s, e in label_segments(is_high):
        st = minute_vars[s].start_s; en = minute_vars[e - 1].end_s; dur = en - st
        if dur > 1800.0:
            label = "saltatory"
        elif dur >= 60.0:
            label = "ZigZag"
        else:
            label = "marked_short"
        out.append(HighVarEpisode(st, en, dur, label))
    return out

def detect_pseudosinusoidal(ctg: CTGSeries, baseline: np.ndarray, sinusoidal_eps: Sequence[SinusoidalEpisode], accels: Sequence[Acceleration]) -> pd.DataFrame:
    """
    Идентифицирует псевдосинусоидальные паттерны.

    Псевдосинусоида отличается от истинной наличием акцелераций внутри
    или в непосредственной близости от синусоподобного эпизода.

    Args:
        ctg (CTGSeries): Данные КТГ.
        baseline (np.ndarray): Рассчитанный ряд базальной линии.
        sinusoidal_eps (Sequence[SinusoidalEpisode]): Список кандидатов на синусоиду.
        accels (Sequence[Acceleration]): Список акцелераций.

    Returns:
        pd.DataFrame: Таблица с псевдосинусоидальными эпизодами.
    """
    rows: List[Dict[str, float]] = []
    for s in sinusoidal_eps:
        has_accel = any((a.start_s < s.end_s) and (a.end_s > s.start_s) for a in accels)
        if has_accel:
            rows.append({"start_s": s.start_s, "end_s": s.end_s, "dur_s": s.dur_s})
    return pd.DataFrame(rows)

# =================================
# «CYCLING» (сон/бодрствование)
# =================================

def detect_cycling(minute_vars: Sequence[MinuteVariability], min_cycle_s: float = 20 * 60.0) -> pd.DataFrame:
    """
    Детектирует паттерн "cycling" (циклы сна/бодрствования плода).

    Паттерн определяется как последовательность фаз:
    низкая вариабельность -> нормальная вариабельность -> низкая вариабельность,
    где каждая фаза имеет достаточную продолжительность.

    Args:
        minute_vars (Sequence[MinuteVariability]): Список поминутных оценок вариабельности.
        min_cycle_s (float): Минимальная длительность каждой фазы цикла в секундах.

    Returns:
        pd.DataFrame: Таблица с обнаруженными циклами.
    """
    if not minute_vars:
        return pd.DataFrame(columns=["start_s", "end_s", "label"])
    t0 = np.array([mv.start_s for mv in minute_vars])
    vv = np.array([mv.var_bpm for mv in minute_vars])
    ok = np.isfinite(vv)
    if not ok.any():
        return pd.DataFrame(columns=["start_s", "end_s", "label"])
    low = (vv < 5.0); normal = (vv >= 5.0) & (vv <= 25.0)
    rows: List[Dict[str, float]] = []
    seg_low = label_segments(low); seg_norm = label_segments(normal)
    for l in seg_low:
        candidates = [n for n in seg_norm if n[0] >= l[1]]
        if not candidates: continue
        n1 = candidates[0]
        l2s = [ll for ll in seg_low if ll[0] >= n1[1]]
        if not l2s: continue
        l2 = l2s[0]
        if (t0[l[1] - 1] - t0[l[0]] >= min_cycle_s
            and t0[n1[1] - 1] - t0[n1[0]] >= min_cycle_s
            and t0[l2[1] - 1] - t0[l2[0]] >= min_cycle_s):
            rows.append({"start_s": float(t0[l[0]]), "end_s": float(t0[l2[1] - 1]), "label":  "cycling"})
    return pd.DataFrame(rows)

# =======================================
# АРТЕФАКТ МАТЕРИНСКОЙ ЧСС (MHR-ARTEFACT)
# =======================================

def maternal_hr_artefact(ctg: CTGSeries, max_diff_bpm: float = 3.0, min_overlap_s: float = 60.0, min_corr: float = 0.95) -> pd.DataFrame:
    """
    Детектирует артефакт материнской ЧСС (MHR).

    Артефакт подозревается на участках, где FHR и MHR очень близки по значению
    и сильно коррелируют. Это указывает на то, что датчик FHR мог
    ошибочно регистрировать сердцебиение матери.

    Args:
        ctg (CTGSeries): Данные КТГ, обязательно содержащие `mhr`.
        max_diff_bpm (float): Максимальная разница между FHR и MHR.
        min_overlap_s (float): Минимальная длительность участка для анализа.
        min_corr (float): Минимальный порог корреляции между FHR и MHR.

    Returns:
        pd.DataFrame: Таблица с участками возможного артефакта MHR.
    """
    _ensure_inputs(ctg)
    if ctg.mhr is None:
        return pd.DataFrame(columns=["start_s", "end_s", "dur_s", "mean_abs_diff", "corr"])
    diff = np.abs(ctg.fhr - ctg.mhr)
    mask = diff <= max_diff_bpm
    segs = label_segments(mask)
    rows: List[Dict[str, float]] = []
    win = seconds_to_samples(30.0, ctg.fs)
    for s, e in segs:
        dur = ctg.t[e - 1] - ctg.t[s]
        if dur >= min_overlap_s:
            a = ctg.fhr[s:e]; b = ctg.mhr[s:e]
            if len(a) >= win:
                corr = float(np.corrcoef(a, b)[0,1])
            else:
                corr = float("nan")
            if np.isnan(corr) or corr >= min_corr:
                rows.append({"start_s": float(ctg.t[s]), "end_s": float(ctg.t[e - 1]), "dur_s": float(dur), "mean_abs_diff": float(np.mean(diff[s:e])), "corr": corr})
    return pd.DataFrame(rows)

# =========================
# ТАХИ/БРАДИ, ОКНА БЕЙЗЛАЙНА
# =========================

@dataclass(frozen=True)
class BaselineAbnormalEpisode:
    """
    Структура для хранения эпизода аномальной базальной линии (тахи/брадикардия).

    Attributes:
        start_s (float): Время начала эпизода в секундах.
        end_s (float): Время окончания эпизода в секундах.
        dur_s (float): Длительность эпизода в секундах.
        baseline_bpm_median (float): Медианное значение бейзлайна в эпизоде.
        kind (Literal[...]): Тип аномалии: 'tachycardia', 'bradycardia', 'amber_100_109'.
    """
    start_s: float
    end_s: float
    dur_s: float
    baseline_bpm_median: float
    kind: Literal["tachycardia", "bradycardia", "amber_100_109"]

def baseline_abnormal_episodes(ctg: CTGSeries, baseline: np.ndarray, window_s: float = 600.0, step_s: float = 60.0) -> pd.DataFrame:
    """
    Идентифицирует устойчивые эпизоды тахикардии или брадикардии.

    Анализирует результаты `baseline_windows` и объединяет смежные окна
    с одинаковым типом аномалии в один длительный эпизод.

    Args:
        ctg (CTGSeries): Данные КТГ.
        baseline (np.ndarray): Рассчитанный ряд базальной линии.
        window_s (float): Ширина окна, использованная в `baseline_windows`.
        step_s (float): Шаг окна, использованный в `baseline_windows`.

    Returns:
        pd.DataFrame: Таблица с эпизодами аномальной базальной линии.
    """
    dfw = baseline_windows(ctg, baseline, window_s=window_s, step_s=step_s)
    rows: List[Dict[str, Union[str, float]]] = []
    def kind(bpm: float, lbl: str) -> Optional[str]:
        if lbl == "red" and bpm > 160: return "tachycardia"
        if lbl == "red" and bpm < 100: return "bradycardia"
        if lbl == "amber" and 100 <= bpm < 110: return "amber_100_109"
        return None
    i = 0
    while i < len(dfw):
        k = kind(dfw.loc[i, "baseline_bpm"], dfw.loc[i, "label"])
        if k is None:
            i += 1; continue
        start = dfw.loc[i, "start_s"]; vals = [dfw.loc[i, "baseline_bpm"]]
        j = i + 1
        while j < len(dfw) and kind(dfw.loc[j, "baseline_bpm"], dfw.loc[j, "label"]) == k:
            vals.append(dfw.loc[j, "baseline_bpm"]); j += 1
        end = dfw.loc[j - 1, "end_s"]; dur = float(end - start)
        rows.append({"start_s": float(start), "end_s": float(end), "dur_s": dur, "baseline_bpm_median": float(np.median(vals)), "kind": k})
        i = j
    return pd.DataFrame(rows)

# =========================
# КЛАССИФИКАЦИИ NICE/NICHD
# =========================

def classify_nice(contractions_label: Literal["white","amber","red"], baseline_label: Literal["white","amber","red"],
                  variability_label: Literal["white","amber","red"], decels_label: Literal["white","amber","red"]) -> Literal["normal","suspicious","pathological"]:
    """
    Выполняет итоговую классификацию КТГ по трехцветной системе NICE.

    - Normal: все четыре компонента 'white'.
    - Pathological: хотя бы один компонент 'red' или два и более 'amber'.
    - Suspicious: все остальные случаи.

    Args:
        contractions_label: Категория схваток.
        baseline_label: Категория базальной линии.
        variability_label: Категория вариабельности.
        decels_label: Категория децелераций.

    Returns:
        Literal["normal","suspicious","pathological"]: Итоговая категория NICE.
    """
    vals = [contractions_label, baseline_label, variability_label, decels_label]
    if "red" in vals or sum(v == "amber" for v in vals) >= 2:
        return "pathological"
    if all(v == "white" for v in vals):
        return "normal"
    return "suspicious"

def classify_nichd(baseline_bpm: float, variability_state: Literal["moderate","minimal/absent","marked"],
                   late_recurrent: bool, variable_recurrent: bool, bradycardia: bool, has_sinusoidal: bool) -> Literal["Category I","Category II","Category III"]:
    """
    Выполняет итоговую классификацию КТГ по трехкатегорийной системе NICHD/ACOG.

    - Category I (норма): нормальный бейзлайн, умеренная вариабельность,
      отсутствие рецидивирующих поздних/вариабельных децелераций.
    - Category III (патология): отсутствие вариабельности в сочетании с
      рецидивирующими децелерациями или брадикардией, либо синусоидальный паттерн.
    - Category II (неопределенная): все остальные случаи.

    Args:
        baseline_bpm: Значение базальной линии.
        variability_state: Состояние вариабельности.
        late_recurrent: Флаг рецидивирующих поздних децелераций.
        variable_recurrent: Флаг рецидивирующих вариабельных децелераций.
        bradycardia: Флаг наличия брадикардии.
        has_sinusoidal: Флаг наличия синусоидального паттерна.

    Returns:
        Literal["Category I","Category II","Category III"]: Итоговая категория NICHD.
    """
    if has_sinusoidal:
        return "Category III"
    if variability_state == "minimal/absent" and (late_recurrent or variable_recurrent or bradycardia):
        return "Category III"
    if 110 <= baseline_bpm <= 160 and variability_state == "moderate" and not (late_recurrent or variable_recurrent):
        return "Category I"
    return "Category II"

# ==============================
# ПРОДВИНУТАЯ АННОТИРОВАННАЯ СХЕМА
# ==============================

_COLORS = {
    "FHR": "#1f77b4",
    "Baseline": "#ff7f0e",
    "acceleration": "#2ca02c",
    "deceleration": "#d62728",
    "early": "#1f77b4",
    "late": "#ff7f0e",
    "variable": "#9467bd",
    "prolonged_deceleration": "#8c564b",
    ">=10min_decel": "#6b4f5b",
    "variability_low": "#e377c2",
    "variability_high": "#bcbd22",
    "bradycardia": "#a50f15",
    "tachycardia": "#08519c",
    "sinusoidal": "#17becf",
    "pseudosinusoidal": "#9edae5",
    "zigzag": "#636363",
    "saltatory": "#ef8d32",
    "marked_short": "#c7af3a",
    "UC_contraction": "#8d6e63",
    "tachysystole": "#fb6a4a",
    "hypertonus": "#cb181d",
    "UC_cluster": "#a6bddb",
    "MVU": "#2c7fb8",
    "MHR_artifact": "#aaaaaa",
    "cycling": "#f0e442",
    "baseline_shift": "#756bb1",
    "NICE_pathological": "#a50f15",
    "NICE_suspicious": "#fd8d3c",
    "NICE_normal": "#31a354",
    "ACOG_Category_III": "#a50f15",
    "ACOG_Category_II": "#fd8d3c",
    "ACOG_Category_I": "#31a354",
}

def _format_event_label(kind: str, payload: Dict[str, float]) -> str:
    """Внутренний хелпер для форматирования текста аннотации на графике."""
    dur = payload.get("duration_s")
    amp = payload.get("amp_bpm") or payload.get("amplitude_bpm")
    text = kind
    if amp is not None and dur is not None:
        text += f"\nΔ={amp:.0f} bpm  t={int(dur)} s"
    elif dur is not None:
        text += f"\nt={int(dur)} s"
    elif amp is not None:
        text += f"\nΔ={amp:.0f} bpm"
    return text

def _fmt_time_mmss(x: float) -> str:
    """Внутренний хелпер для форматирования времени в ММ:СС."""
    s = int(x); m, s = divmod(s, 60); return f"{m:02d}:{s:02d}"

def _window_iter(t0: float, t1: float, window_s: float = 600.0, step_s: float = 600.0):
    """Внутренний итератор по временным окнам."""
    cur = t0
    while cur + window_s <= t1 + 1e-9:
        yield (cur, cur + window_s); cur += step_s

def _overlap(a0: float, a1: float, b0: float, b1: float) -> float:
    """Внутренний хелпер для расчета длины пересечения двух интервалов."""
    return max(0.0, min(a1, b1) - max(a0, b0))

@dataclass(frozen=True)
class AnalysisSummary:
    """
    Сводка ключевых результатов анализа КТГ (обычно за последний период).

    Attributes:
        baseline_bpm (float): Медианное значение базальной линии.
        baseline_label: Категория базальной линии по NICE.
        variability_state: Состояние вариабельности по NICHD.
        decels_label: Категория децелераций по NICE.
        contractions_label: Категория схваток по NICE.
        nice_overall: Итоговая категория по NICE.
        nichd_overall: Итоговая категория по NICHD/ACOG.
        repetitive_fraction (float): Доля схваток с децелерациями.
    """
    baseline_bpm: float
    baseline_label: Literal["white","amber","red"]
    variability_state: Literal["moderate","minimal/absent","marked"]
    decels_label: Literal["white","amber","red"]
    contractions_label: Literal["white","amber","red"]
    nice_overall: Literal["normal","suspicious","pathological"]
    nichd_overall: Literal["Category I","Category II","Category III"]
    repetitive_fraction: float

@dataclass(frozen=True)
class AnalysisResult:
    """
    Полный контейнер результатов анализа КТГ.

    Содержит все найденные события, рассчитанные параметры и итоговые сводки.
    """
    baseline: np.ndarray
    uc_segments: List[Tuple[int, int]]
    accelerations: List[Acceleration]
    decelerations: List[Deceleration]
    minute_var: List[MinuteVariability]
    variability_episodes: List[VariabilityEpisode]
    high_variability: List[HighVarEpisode]
    sinusoidal: List[SinusoidalEpisode]
    pseudosinusoidal: pd.DataFrame
    tachysystole: pd.DataFrame
    hypertonus: pd.DataFrame
    contraction_clusters: pd.DataFrame
    montevideo_units: pd.DataFrame
    mhr_artifact: pd.DataFrame
    baseline_windows: pd.DataFrame
    baseline_abnormal: pd.DataFrame
    baseline_shift: pd.DataFrame
    cycling: pd.DataFrame
    summary: AnalysisSummary

    def to_dict(self) -> Dict[str, object]:
        """
        Сериализует результаты анализа в JSON-совместимый словарь.

        Returns:
            Dict[str, object]: Словарь с результатами.
        """
        def _ser_list_dc(lst): return [asdict(x) for x in lst]
        def _ser_df(df): return [] if df is None or (hasattr(df, "empty") and df.empty) else df.to_dict(orient="records")
        return {
            "baseline": self.baseline.tolist(),
            "uc_segments": [(int(s), int(e)) for s, e in self.uc_segments],
            "accelerations": _ser_list_dc(self.accelerations),
            "decelerations": _ser_list_dc(self.decelerations),
            "minute_var": _ser_list_dc(self.minute_var),
            "variability_episodes": _ser_list_dc(self.variability_episodes),
            "high_variability": _ser_list_dc(self.high_variability),
            "sinusoidal": _ser_list_dc(self.sinusoidal),
            "pseudosinusoidal": _ser_df(self.pseudosinusoidal),
            "tachysystole": _ser_df(self.tachysystole),
            "hypertonus": _ser_df(self.hypertonus),
            "contraction_clusters": _ser_df(self.contraction_clusters),
            "montevideo_units": _ser_df(self.montevideo_units),
            "mhr_artifact": _ser_df(self.mhr_artifact),
            "baseline_windows": _ser_df(self.baseline_windows),
            "baseline_abnormal": _ser_df(self.baseline_abnormal),
            "baseline_shift": _ser_df(self.baseline_shift),
            "cycling": _ser_df(self.cycling),
            "summary": asdict(self.summary),
        }

# ---- внутренние хелперы для лент ----

def _nice_timeline(ctg: CTGSeries, result: AnalysisResult, window_s: float = 600.0) -> List[Tuple[float, float, str]]:
    """Внутренний хелпер для построения временной ленты категорий NICE."""
    out: List[Tuple[float, float, str]] = []
    t0, t1 = float(ctg.t[0]), float(ctg.t[-1])

    low_minutes = [(mv.start_s, mv.end_s) for mv in result.minute_var if np.isfinite(mv.var_bpm) and mv.var_bpm < 5.0]
    high_minutes = [(mv.start_s, mv.end_s) for mv in result.minute_var if np.isfinite(mv.var_bpm) and mv.var_bpm > 25.0]

    for w0, w1 in _window_iter(t0, t1, window_s, window_s):
        i0 = max(0, seconds_to_samples(w0 - t0, ctg.fs))
        i1 = min(ctg.fhr.size, seconds_to_samples(w1 - t0, ctg.fs))
        bmed = float(np.nanmedian(result.baseline[i0:i1]))
        b_label = baseline_category_nice(bmed)

        low_overlap = sum(_overlap(w0, w1, a, b) for a, b in low_minutes)
        high_overlap = sum(_overlap(w0, w1, a, b) for a, b in high_minutes)
        v_label: Literal["white","amber","red"] = "white"
        if low_overlap >= 0.5 * (w1 - w0) or high_overlap >= 0.5 * (w1 - w0):
            v_label = "red"
        elif low_overlap >= 0.2 * (w1 - w0) or high_overlap >= 0.2 * (w1 - w0):
            v_label = "amber"

        d_label: Literal["white","amber","red"] = "white"
        in_window_decs = [d for d in result.decelerations if not (d.end_s <= w0 or d.start_s >= w1)]
        if any(d.dur_s >= 180.0 or (hasattr(d, "baseline_change") and d.baseline_change) for d in in_window_decs):
            d_label = "red"
        else:
            uc_in = [(us, ue) for (us, ue) in result.uc_segments if not (ctg.t[ue - 1] <= w0 or ctg.t[us] >= w1)]
            if uc_in:
                flags = []
                for us, ue in uc_in:
                    ut0, ut1 = ctg.t[us], ctg.t[ue - 1]
                    flags.append(any((d.start_s < ut1) and (d.end_s > ut0) and (d.cls in ("late","variable")) for d in in_window_decs))
                if sum(flags) / len(flags) > 0.5:
                    d_label = "amber"

        c_label: Literal["white","amber","red"] = "white"
        if (not result.tachysystole.empty and any(_overlap(w0, w1, float(r.start_s), float(r.end_s)) > 0 for r in result.tachysystole.itertuples())) or \
           (not result.hypertonus.empty and any(_overlap(w0, w1, float(r.start_s), float(r.end_s)) > 0 for r in result.hypertonus.itertuples())):
            c_label = "amber"

        overall = classify_nice(c_label, b_label, v_label, d_label)
        out.append((w0, w1, f"NICE_{overall}"))
    return out

def _nichd_timeline(ctg: CTGSeries, result: AnalysisResult, window_s: float = 600.0) -> List[Tuple[float, float, str]]:
    """Внутренний хелпер для построения временной ленты категорий NICHD/ACOG."""
    out: List[Tuple[float, float, str]] = []
    t0, t1 = float(ctg.t[0]), float(ctg.t[-1])
    minutes = [(mv.start_s, mv.end_s, mv.var_bpm) for mv in result.minute_var if np.isfinite(mv.var_bpm)]
    for w0, w1 in _window_iter(t0, t1, window_s, window_s):
        i0 = max(0, seconds_to_samples(w0 - t0, ctg.fs))
        i1 = min(ctg.fhr.size, seconds_to_samples(w1 - t0, ctg.fs))
        bmed = float(np.nanmedian(result.baseline[i0:i1]))
        vals = [v for a, b, v in minutes if not (b <= w0 or a >= w1)]
        if len(vals) == 0:
            var_state: Literal["moderate","minimal/absent","marked"] = "moderate"
        else:
            med = float(np.median(vals))
            if med < 2.0:
                var_state = "minimal/absent"  # уточнение: near-absent
            elif med > 25.0:
                var_state = "marked"
            else:
                var_state = "moderate"
        in_window_decs = [d for d in result.decelerations if not (d.end_s <= w0 or d.start_s >= w1)]
        uc_in = [(us, ue) for (us, ue) in result.uc_segments if not (ctg.t[ue - 1] <= w0 or ctg.t[us] >= w1)]
        def frac(kind: str) -> float:
            if not uc_in: return 0.0
            flags = []
            for us, ue in uc_in:
                ut0, ut1 = ctg.t[us], ctg.t[ue - 1]
                flags.append(any((d.start_s < ut1) and (d.end_s > ut0) and (d.cls == kind) for d in in_window_decs))
            return sum(flags) / len(flags) if len(flags) else 0.0
        late_rec = frac("late") > 0.5
        var_rec = frac("variable") > 0.5
        brady = bmed < 110.0
        has_sinus = any(not (s.end_s <= w0 or s.start_s >= w1) for s in result.sinusoidal)
        cat = classify_nichd(bmed, var_state, late_rec, var_rec, brady, has_sinus)
        out.append((w0, w1, f"ACOG_{cat.replace(' ', '_')}"))
    return out

# ---- визуализация ----

def plot_ctg_annotated(
    ctg: CTGSeries,
    result: AnalysisResult,
    t_start: Optional[float] = None,
    t_end: Optional[float] = None,
    annotate: bool = True,
    show_uc: bool = True,
    show_categories: bool = True,
    max_labels_per_type: int = 3,
    show_short_high_var: bool = False,
    time_format: str = "mmss",
    figsize_fhr: Tuple[float, float] = (20, 7),
    figsize_uc: Tuple[float, float] = (20, 4),
    separate_figures: bool = True,
) -> None:
    """
    Визуализирует результаты анализа КТГ на двух отдельных графиках.

    1.  **График FHR**: Отображает сырой FHR, рассчитанную базальную линию,
        все аномалии FHR (акцелерации, децелерации, аномалии вариабельности и т.д.)
        в виде закрашенных областей и аннотаций. Также включает ленты
        итоговых категорий NICE и ACOG.
    2.  **График UC**: Отображает сырую токограмму, детектированные схватки,
        и аномалии сократительной активности (тахисистолия, гипертонус,
        кластеры, MVU).

    Args:
        ctg (CTGSeries): Исходные данные КТГ.
        result (AnalysisResult): Результаты анализа от `analyze_ctg`.
        t_start (Optional[float]): Начальное время для отображения (в секундах).
        t_end (Optional[float]): Конечное время для отображения (в секундах).
        annotate (bool): Включает текстовые аннотации для событий на графике.
        show_uc (bool): Отображать ли второй график с анализом UC.
        show_categories (bool): Отображать ли ленты категорий NICE/ACOG.
        max_labels_per_type (int): Максимальное количество аннотаций для одного типа события.
        show_short_high_var (bool): Показывать ли эпизоды вариабельности >25 bpm.
        time_format (str): Формат временной оси ('mmss' или 'seconds').
        figsize_fhr (Tuple[float, float]): Размер графика FHR.
        figsize_uc (Tuple[float, float]): Размер графика UC.
        separate_figures (bool): Управляет созданием отдельных окон для графиков (не используется в некоторых средах).
    """
    n = len(ctg.fhr)
    total_s = (n - 1) / ctg.fs
    lo = 0.0 if t_start is None else max(0.0, t_start)
    hi = total_s if t_end is None else min(total_s, t_end)
    i0 = int(lo * ctg.fs); i1 = int(hi * ctg.fs)
    t = np.arange(i0, i1) / ctg.fs

    # ---------- FHR FIGURE ----------
    fig_fhr, ax_fhr = plt.subplots(1, 1, figsize=figsize_fhr)
    label_counts: Dict[str, int] = defaultdict(int)
    legend_map_fhr: Dict[str, str] = {}

    def add_span_fhr(x0: float, x1: float, key: str,
                     legend_label: Optional[str] = None,
                     annot_payload: Optional[Dict[str, float]] = None,
                     alpha: float = 0.18) -> None:
        c = _COLORS.get(key, "#999999")
        start = max(x0, lo); end = min(x1, hi)
        if end <= start: return
        ax_fhr.axvspan(start, end, color=c, alpha=alpha)
        if annotate and legend_label and label_counts[legend_label] < max_labels_per_type:
            xm = (start + end) / 2
            center_idx = max(i0, min(i1 - 1, int(round(xm * ctg.fs))))
            pad = max(1, int(5 * ctg.fs))
            win = slice(max(i0, center_idx - pad), min(i1, center_idx + pad))
            window = ctg.fhr[win]
            y = float(np.nanmedian(window)) + 10.0 if np.isfinite(window).any() else ax_fhr.get_ylim()[1] * 0.9
            text = legend_label if annot_payload is None else _format_event_label(legend_label, annot_payload)
            ax_fhr.text(xm, y, text, ha="center", va="bottom", fontsize=8,
                        bbox=dict(boxstyle="round,pad=0.2", fc="white", alpha=0.65, ec=c))
            label_counts[legend_label] += 1
        if legend_label: legend_map_fhr[legend_label] = c

    # линии
    fhr_line, = ax_fhr.plot(t, ctg.fhr[i0:i1], lw=0.9, label="FHR", color=_COLORS["FHR"])
    base_line, = ax_fhr.plot(t, result.baseline[i0:i1], lw=1.5, label="Baseline", color=_COLORS["Baseline"])
    ax_fhr.axhline(110, color="#cccccc", lw=0.8, ls="--"); ax_fhr.axhline(160, color="#cccccc", lw=0.8, ls="--")
    ax_fhr.set_ylabel("FHR, bpm")
    ax_fhr.grid(True, alpha=0.25); ax_fhr.minorticks_on(); ax_fhr.grid(which="minor", alpha=0.08)

    # FHR-события
    dec_10min = [d for d in result.decelerations if getattr(d, "baseline_change", False)]
    prolonged = [d for d in result.decelerations if d.prolonged]
    for d in dec_10min: add_span_fhr(d.start_s, d.end_s, ">=10min_decel", "≥10 min decel", {"duration_s": d.dur_s, "amp_bpm": d.amp_bpm}, alpha=0.22)
    for d in prolonged: add_span_fhr(d.start_s, d.end_s, "prolonged_deceleration", "Prolonged decel", {"duration_s": d.dur_s, "amp_bpm": d.amp_bpm})
    for d in [d for d in result.decelerations if d.cls == "late"]:
        add_span_fhr(d.start_s, d.end_s, "late", "Late decel", {"duration_s": d.dur_s, "amp_bpm": d.amp_bpm})
    for d in [d for d in result.decelerations if d.cls == "variable"]:
        add_span_fhr(d.start_s, d.end_s, "variable", "Variable decel", {"duration_s": d.dur_s, "amp_bpm": d.amp_bpm})
    for d in [d for d in result.decelerations if d.cls == "early"]:
        add_span_fhr(d.start_s, d.end_s, "early", "Early decel", {"duration_s": d.dur_s, "amp_bpm": d.amp_bpm})
    for a in result.accelerations:
        add_span_fhr(a.start_s, a.end_s, "acceleration", "Acceleration", {"duration_s": a.dur_s, "amp_bpm": a.amp_bpm})
    for ep in result.variability_episodes:
        if ep.label == "low_var":
            add_span_fhr(ep.start_s, ep.end_s, "variability_low", "<5 bpm variability")
        elif ep.label == "high_var" and show_short_high_var:
            add_span_fhr(ep.start_s, ep.end_s, "variability_high", ">25 bpm variability")
    for hv in result.high_variability:
        human = {"marked_short": "Marked variability", "ZigZag": "ZigZag variability", "saltatory": "Saltatory variability"}[hv.label]
        add_span_fhr(hv.start_s, hv.end_s, hv.label if hv.label in _COLORS else "zigzag", human)
    for s in result.sinusoidal:
        add_span_fhr(s.start_s, s.end_s, "sinusoidal", "Sinusoidal pattern", {"amp_bpm": s.amp_half_bpm * 2, "duration_s": s.dur_s})
    if not result.pseudosinusoidal.empty:
        for _, r in result.pseudosinusoidal.iterrows():
            add_span_fhr(float(r["start_s"]), float(r["end_s"]), "pseudosinusoidal", "Pseudo-sinusoidal", alpha=0.12)
    if not result.baseline_abnormal.empty:
        for _, r in result.baseline_abnormal.iterrows():
            kind = r["kind"]
            lbl = "Baseline bradycardia" if kind == "bradycardia" else ("Baseline tachycardia" if kind == "tachycardia" else "Baseline 100–109")
            key = "bradycardia" if kind == "bradycardia" else ("tachycardia" if kind == "tachycardia" else "variability_high")
            add_span_fhr(float(r["start_s"]), float(r["end_s"]), key, lbl, {"duration_s": r.get("dur_s"), "amp_bpm": r.get("baseline_bpm_median")})
    if not result.baseline_shift.empty:
        for _, r in result.baseline_shift.iterrows():
            add_span_fhr(float(r["start_s"]), float(r["end_s"]), "baseline_shift", "Baseline shift",
                         {"amplitude_bpm": abs(float(r["delta_bpm"]))}, alpha=0.12)
    if not result.mhr_artifact.empty:
        for _, r in result.mhr_artifact.iterrows():
            add_span_fhr(float(r["start_s"]), float(r["end_s"]), "MHR_artifact", "Possible MHR artefact", alpha=0.10)
    if not result.cycling.empty:
        for _, r in result.cycling.iterrows():
            add_span_fhr(float(r["start_s"]), float(r["end_s"]), "cycling", "Cycling", alpha=0.10)

    # Ленты категорий только на FHR
    if show_categories:
        y0, y1 = ax_fhr.get_ylim()
        h = (y1 - y0) * 0.06
        ax_fhr.set_ylim(y0, y1 + h * 2.5)
        def draw_row(eps: List[Tuple[float, float, str]], base_y: float, label: str):
            for s, e, k in eps:
                if e < lo or s > hi: continue
                ax_fhr.add_patch(Rectangle((max(s, lo), base_y), min(e, hi) - max(s, lo), h*0.8,
                                           facecolor=_COLORS.get(k, "#999999"), alpha=0.35,
                                           edgecolor=_COLORS.get(k, "#999999"), lw=0.5))
            ax_fhr.text(lo, base_y + h*0.4, label, va="center", ha="left", fontsize=9)
        draw_row(_nice_timeline(ctg, result), y1 + h*0.2, "NICE")
        draw_row(_nichd_timeline(ctg, result), y1 + h*1.2, "ACOG")

    # ось времени
    if time_format == "mmss":
        ax_fhr.set_xlabel("Время (ММ:СС)")
        ax_fhr.xaxis.set_major_formatter(plt.FuncFormatter(lambda x, p: _fmt_time_mmss(x)))
    else:
        ax_fhr.set_xlabel("Время (сек)")

    # легенда FHR
    fhr_handles: List[object] = [fhr_line, base_line]
    for lbl, col in sorted(legend_map_fhr.items()):
        fhr_handles.append(mpatches.Patch(color=col, alpha=0.25, label=lbl))
    ax_fhr.legend(fhr_handles, [h.get_label() for h in fhr_handles],
                  loc="upper center", bbox_to_anchor=(0.5, 1.15),
                  ncol=min(6, len(fhr_handles)), fontsize=9, framealpha=0.9)
    plt.tight_layout()
    plt.show()

    # ---------- UC FIGURE ----------
    if show_uc and ctg.uc is not None:
        fig_uc, ax_uc = plt.subplots(1, 1, figsize=figsize_uc)
        uc_legend: Dict[str, str] = {}
        def add_span_uc(x0: float, x1: float, key: str, legend_label: Optional[str] = None,
                        alpha: float = 0.18, ymin: float = 0.0, ymax: float = 1.0) -> None:
            c = _COLORS.get(key, "#999999")
            start = max(x0, lo); end = min(x1, hi)
            if end <= start: return
            ax_uc.axvspan(start, end, color=c, alpha=alpha, ymin=ymin, ymax=ymax)
            if legend_label: uc_legend[legend_label] = c

        uc_line, = ax_uc.plot(t, ctg.uc[i0:i1], lw=0.9, label="UC", color="#336699")
        ax_uc.set_ylabel("UC"); ax_uc.grid(True, alpha=0.25)
        ax_uc.minorticks_on(); ax_uc.grid(which="minor", alpha=0.08)

        # схватки
        for us, ue in result.uc_segments:
            s = ctg.t[us]; e = ctg.t[ue-1]
            if e < lo or s > hi: continue
            add_span_uc(s, e, "UC_contraction", legend_label="Contraction", alpha=0.10)

        # тахисистолия NICE и ACOG двумя верхними полосами
        if not result.tachysystole.empty:
            df_nice = result.tachysystole[result.tachysystole["tachysystole_nice"]]
            if not df_nice.empty:
                for _, row in df_nice.iterrows():
                    add_span_uc(float(row["start_s"]), float(row["end_s"]),
                                "tachysystole", legend_label="Tachysystole (NICE)",
                                alpha=0.25, ymin=0.90, ymax=0.98)
            if "rolling_mean_30m" in result.tachysystole and "tachysystole_acog" in result.tachysystole:
                df_acog = result.tachysystole[result.tachysystole["tachysystole_acog"]]
                if not df_acog.empty:
                    for _, row in df_acog.iterrows():
                        add_span_uc(float(row["start_s"]), float(row["end_s"]),
                                    "tachysystole", legend_label="Tachysystole (ACOG)",
                                    alpha=0.20, ymin=0.82, ymax=0.90)

        # гипертонус
        if not result.hypertonus.empty:
            for _, r in result.hypertonus.iterrows():
                add_span_uc(float(r["start_s"]), float(r["end_s"]),
                            "hypertonus", legend_label="Hypertonus (≥2m)",
                            alpha=0.25, ymin=0.70, ymax=0.82)

        # кластеры
        if not result.contraction_clusters.empty:
            for _, r in result.contraction_clusters.iterrows():
                add_span_uc(float(r["start_s"]), float(r["end_s"]),
                            "UC_cluster", legend_label="Clustered contractions",
                            alpha=0.20, ymin=0.58, ymax=0.70)

        # MVU
        ax_mvu = None
        if not result.montevideo_units.empty:
            ax_mvu = ax_uc.twinx()
            mvu_df = result.montevideo_units.copy()
            ax_mvu.step(mvu_df["end_s"], mvu_df["mvu"], where="post", lw=1.2, label="MVU", color=_COLORS["MVU"])
            ax_mvu.axhline(200, lw=0.8, ls="--", color="#999999")
            ax_mvu.set_ylabel("MVU")

        # ось времени
        if time_format == "mmss":
            ax_uc.set_xlabel("Время (ММ:СС)")
            ax_uc.xaxis.set_major_formatter(plt.FuncFormatter(lambda x, p: _fmt_time_mmss(x)))
        else:
            ax_uc.set_xlabel("Время (сек)")

        # легенда UC: линии + патчи
        uc_handles: List[object] = [uc_line]
        for lbl, col in sorted(uc_legend.items()):
            uc_handles.append(mpatches.Patch(color=col, alpha=0.25, label=lbl))
        if ax_mvu is not None:
            h2, l2 = ax_mvu.get_legend_handles_labels()
            uc_handles += h2
        ax_uc.legend(uc_handles, [h.get_label() for h in uc_handles],
                     loc="upper center", bbox_to_anchor=(0.5, 1.12),
                     ncol=min(6, len(uc_handles)), fontsize=9, framealpha=0.9)

        plt.tight_layout()
        plt.show()


# ===========================
# СВОДКА ПАЙПЛАЙНА (END-TO-END)
# ===========================

def analyze_ctg(ctg: CTGSeries, ga_weeks: Optional[float] = 39.0) -> AnalysisResult:
    """
    Выполняет полный end-to-end анализ записи КТГ.

    Пайплайн анализа:
    1. Детекция событий на токограмме (схватки, тахисистолия и др.).
    2. Оценка базальной линии FHR с учетом найденных событий.
    3. Детекция акцелераций и децелераций на основе уточненной базальной линии.
    4. Расчет поминутной вариабельности и детектирование аномальных эпизодов.
    5. Поиск специфических паттернов (синусоида, ZigZag, cycling).
    6. Детекция артефакта материнской ЧСС (если MHR доступен).
    7. Формирование итоговой сводки и классификаций по NICE и NICHD.

    Args:
        ctg (CTGSeries): Входные данные КТГ.
        ga_weeks (Optional[float]): Гестационный возраст в неделях для корректной
                                    детекции акцелераций.

    Returns:
        AnalysisResult: Объект, содержащий все результаты анализа.
    """
    _ensure_inputs(ctg)
    # UC
    uc_segs = detect_uc_segments(ctg)
    tachy_df = tachysystole_table(ctg, uc_segs)
    hyper_df = hypertonus_from_uc(ctg, uc_segs)
    clusters_df = cluster_triplet_contractions(ctg, uc_segs)
    mvu_df = montevideo_units(ctg)

    # baseline (черновой → уточнение с масками)
    baseline0 = estimate_baseline(ctg, uc_segments=uc_segs, round_to_5bpm=True)
    accs0 = detect_accelerations(ctg, baseline0, ga_weeks=ga_weeks)
    dec0 = detect_decelerations(ctg, baseline0, uc_segments=uc_segs)
    acc_segments = [(seconds_to_samples(a.start_s - ctg.t[0], ctg.fs), seconds_to_samples(a.end_s - ctg.t[0], ctg.fs)) for a in accs0]
    dec_segments = [(seconds_to_samples(d.start_s - ctg.t[0], ctg.fs), seconds_to_samples(d.end_s - ctg.t[0], ctg.fs)) for d in dec0]
    baseline = estimate_baseline(ctg, acc_segments=acc_segments, dec_segments=dec_segments, uc_segments=uc_segs, round_to_5bpm=True)

    # события на уточненном baseline
    accs = detect_accelerations(ctg, baseline, ga_weeks=ga_weeks)
    decs = detect_decelerations(ctg, baseline, uc_segments=uc_segs)

    # вариабельность и эпизоды
    mv = minute_variability(ctg, uc_segments=uc_segs,
                            acc_segments=[(seconds_to_samples(a.start_s - ctg.t[0], ctg.fs), seconds_to_samples(a.end_s - ctg.t[0], ctg.fs)) for a in accs],
                            dec_segments=[(seconds_to_samples(d.start_s - ctg.t[0], ctg.fs), seconds_to_samples(d.end_s - ctg.t[0], ctg.fs)) for d in decs])
    var_eps = variability_episodes(mv)
    highvar = detect_high_variability(mv)

    # синусоида/псевдосинусоида
    sinus = detect_sinusoidal(ctg, baseline)
    pseudo = detect_pseudosinusoidal(ctg, baseline, sinus, accs)

    # окна бейзлайна, аномалии и сдвиги
    dfw = baseline_windows(ctg, baseline)
    abn_base_df = baseline_abnormal_episodes(ctg, baseline)
    shift_df = baseline_shift_events(ctg, baseline)

    # cycling
    cycling_df = detect_cycling(mv)

    # артефакт MHR
    mhr_art_df = maternal_hr_artefact(ctg)

    # сводные ярлыки (последние 10 мин)
    tail = seconds_to_samples(600.0, ctg.fs)
    baseline_tail = float(np.nanmedian(baseline[-tail:]))
    baseline_label = baseline_category_nice(baseline_tail)

    # вариабельность: статус и NICE-ярлык по длительности эпизодов
    variability_label: Literal["white","amber","red"] = "white"
    variability_state: Literal["moderate","minimal/absent","marked"] = "moderate"
    low_long  = any(ep.label == "low_var"  and ep.dur_s > 50 * 60 for ep in var_eps)
    low_mid   = any(ep.label == "low_var"  and 30 * 60 <= ep.dur_s <= 50 * 60 for ep in var_eps)
    high_long = any(ep.label == "high_var" and ep.dur_s > 25 * 60 for ep in var_eps)
    high_mid  = any(ep.label == "high_var" and 15 * 60 <= ep.dur_s <= 25 * 60 for ep in var_eps)
    if low_long or high_long:
        variability_label = "red"
        variability_state = "minimal/absent" if low_long else "marked"
    elif low_mid or high_mid:
        variability_label = "amber"
        variability_state = "minimal/absent" if low_mid else "marked"

    # децелерации: красный если ≥3 мин или смена бейзлайна; иначе amber при recurrent late/variable >50%
    decels_label: Literal["white","amber","red"] = "white"
    if any(d.dur_s >= 180.0 for d in decs) or any(d.baseline_change for d in decs):
        decels_label = "red"
    else:
        rep_all = repetitive_fraction(decs, uc_segs, ctg.t)
        if rep_all > 0.5 and any(d.cls in ("late", "variable") for d in decs):
            decels_label = "amber"

    # схватки: amber если тахисистолия NICE или гипертонус
    contractions_label: Literal["white","amber","red"] = "white"
    if (not tachy_df.empty and tachy_df["tachysystole_nice"].any()) or (not hyper_df.empty):
        contractions_label = "amber"

    # сводные категории
    nice_overall = classify_nice(contractions_label, baseline_label, variability_label, decels_label)
    nichd_overall = classify_nichd(
        baseline_tail,
        variability_state,
        late_recurrent=(repetitive_fraction([d for d in decs if d.cls == "late"], uc_segs, ctg.t) > 0.5),
        variable_recurrent=(repetitive_fraction([d for d in decs if d.cls == "variable"], uc_segs, ctg.t) > 0.5),
        bradycardia=(baseline_tail < 110.0),
        has_sinusoidal=(len(sinus) > 0),
    )

    summary = AnalysisSummary(
        baseline_bpm=baseline_tail,
        baseline_label=baseline_label,
        variability_state=variability_state,
        decels_label=decels_label,
        contractions_label=contractions_label,
        nice_overall=nice_overall,
        nichd_overall=nichd_overall,
        repetitive_fraction=repetitive_fraction(decs, uc_segs, ctg.t),
    )

    return AnalysisResult(
        baseline=baseline,
        uc_segments=uc_segs,
        accelerations=accs,
        decelerations=decs,
        minute_var=mv,
        variability_episodes=var_eps,
        high_variability=highvar,
        sinusoidal=sinus,
        pseudosinusoidal=pseudo,
        tachysystole=tachy_df,
        hypertonus=hyper_df,
        contraction_clusters=clusters_df,
        montevideo_units=mvu_df,
        mhr_artifact=mhr_art_df,
        baseline_windows=dfw,
        baseline_abnormal=abn_base_df,
        baseline_shift=shift_df,
        cycling=cycling_df,
        summary=summary,
    )


# ===========================
# ИНТЕГРАЦИЯ С SPAM17 ДАТАСЕТОМ
# ===========================

def load_spam17_ctg(file_path: str) -> CTGSeries:
    """
    Загружает данные КТГ из файла формата .mat датасета SPAM17.

    Функция пытается автоматически определить ряды FHR, UC и частоту
    дискретизации внутри файла.

    Args:
        file_path (str): Путь к .mat файлу.

    Returns:
        CTGSeries: Загруженные и отформатированные данные КТГ.

    Raises:
        CTGInputError: Если не удается загрузить файл или найти в нем FHR-ряд.
    """
    from pathlib import Path
    from scipy.io import loadmat

    try:
        data = loadmat(file_path)
        # частота дискретизации
        fs = 4.0
        # попытки извлечь fs из разных структур
        for key in ("Fs", "fs", "sampling_rate"):
            if key in data and np.isscalar(data[key]):
                fs = float(data[key]); break
        if "info" in data and hasattr(data["info"], "dtype"):
            try:
                candidate = np.array(data["info"]).squeeze()
                fs_val = np.array(candidate).astype(object)
                # часто info содержит структуру с первым полем Fs
                fs = float(np.array(data["info"][0][0]).ravel()[0]) if np.isfinite(float(np.array(data["info"][0][0]).ravel()[0])) else fs
            except Exception:
                pass

        # FHR и UC
        def _best_array(keys_hint):
            for k in keys_hint:
                if k in data and isinstance(data[k], np.ndarray) and data[k].size > 100:
                    return data[k].flatten().astype(float)
            # fallback: берём крупнейший массив
            arrays = [(k, v) for k, v in data.items() if isinstance(v, np.ndarray) and v.size > 100]
            arrays.sort(key=lambda x: x[1].size, reverse=True)
            return arrays[0][1].flatten().astype(float) if arrays else np.array([], dtype=float)

        fhr = _best_array(("fhr", "FHR"))
        uc  = _best_array(("toco", "TOCO", "uc", "UC"))

        if fhr.size == 0:
            raise CTGInputError("В файле не найден FHR-ряд.")

        min_len = min(len(fhr), len(uc)) if uc.size else len(fhr)
        fhr = fhr[:min_len]
        uc  = uc[:min_len] if uc.size else None
        t = np.arange(len(fhr)) / fs

        return CTGSeries(t=t, fhr=fhr, uc=uc if (uc is not None and np.any(uc != 0)) else None, fs=fs, mhr=None, uc_is_iupc=False)

    except Exception as e:
        raise CTGInputError(f"Ошибка загрузки файла {Path(file_path).name}: {e}")


def analyze_spam17_file(file_path: str, ga_weeks: float = 39.0, show_plots: bool = True, debug: bool = False) -> AnalysisResult:
    """
    Выполняет полный анализ одного файла из датасета SPAM17.

    Эта функция-обертка загружает данные, запускает полный пайплайн анализа,
    выводит краткую сводку в консоль и отображает аннотированные графики.

    Args:
        file_path (str): Путь к .mat файлу.
        ga_weeks (float): Гестационный возраст для анализа.
        show_plots (bool): Если True, отображает графики с результатами.

    Returns:
        AnalysisResult: Объект с полными результатами анализа.
    """
    from pathlib import Path as _Path_for_print
    print(f"Анализ файла: /data/{_Path_for_print(file_path).name}")
    print("=" * 50)

    ctg = load_spam17_ctg(file_path)
    duration_sec = float(ctg.t[-1] - ctg.t[0])
    print(f"Длительность записи: {duration_sec:.1f} сек ({duration_sec/60.0:.1f} мин)")
    print(f"Частота дискретизации: {ctg.fs} Гц")
    print(f"Размер FHR: {ctg.fhr.size} отсчетов")
    print(f"UC доступен: {'Да' if ctg.uc is not None else 'Нет'}")

    result = analyze_ctg(ctg, ga_weeks=ga_weeks)

    # write debug dumps if requested (mirrors C++ debug files)
    if debug:
        import os
        os.makedirs('/app/out_debug', exist_ok=True)
        with open('/app/out_debug/uc_segments.txt', 'w') as f:
            for s,e in result.uc_segments:
                f.write(f"{s} {e}\n")
        with open('/app/out_debug/tachysystole.txt', 'w') as f:
            for row in (result.tachysystole.to_dict(orient='records') if hasattr(result.tachysystole, 'to_dict') else []):
                f.write(' '.join(f"{k}:{v}" for k,v in row.items()) + "\n")
        with open('/app/out_debug/accs.txt', 'w') as f:
            for a in result.accelerations:
                f.write(f"{a.start_s} {a.end_s} {a.dur_s} {a.amp_bpm}\n")
        with open('/app/out_debug/decs.txt', 'w') as f:
            for d in result.decelerations:
                f.write(f"{d.start_s} {d.end_s} {d.dur_s} {d.amp_bpm}\n")
        with open('/app/out_debug/baseline.txt','w') as f:
            for v in result.baseline:
                f.write(f"{v}\n")
        with open('/app/out_debug/minute_var.txt','w') as f:
            for m in result.minute_var:
                f.write(f"{m.start_s} {m.end_s} {m.var_bpm}\n")

    s = result.summary
    print("\nСВОДКА АНАЛИЗА:")
    print(f"Бейзлайн: {s.baseline_bpm:.1f} bpm ({s.baseline_label})")
    print(f"Вариабельность: {s.variability_state} (NICE={s.nice_overall})")
    print(f"Децелерации: {s.decels_label}; Recurrent: {s.repetitive_fraction:.1%}")
    print(f"Схватки: {s.contractions_label}; ACOG/NICHD: {s.nichd_overall}")

    # Флаги
    if not result.tachysystole.empty and result.tachysystole["tachysystole_nice"].any():
        print("⚠️  Обнаружена тахисистолия (NICE)")
    if not result.tachysystole.empty and result.tachysystole["tachysystole_acog"].any():
        print("⚠️  Обнаружена тахисистолия (ACOG)")
    if not result.hypertonus.empty:
        print("⚠️  Обнаружен гипертонус")
    if not result.mhr_artifact.empty:
        print("⚠️  Возможен артефакт материнской ЧСС")

    if show_plots:
        print_category_explainer()
        plot_ctg_annotated(ctg, result, t_start=ctg.t[0], t_end=ctg.t[-1],
                        show_uc=True, show_categories=True, separate_figures=True)

    return result


def batch_analyze_spam17(data_dir: str, pattern: str = "*.mat", max_files: int = 10) -> pd.DataFrame:
    """
    Выполняет пакетный анализ нескольких файлов из датасета SPAM17.

    Функция находит файлы по заданному шаблону в директории, анализирует
    каждый из них и возвращает сводную таблицу с ключевыми результатами.

    Args:
        data_dir (str): Путь к директории с файлами.
        pattern (str): Шаблон для поиска файлов (например, "*.mat").
        max_files (int): Максимальное количество файлов для обработки.

    Returns:
        pd.DataFrame: Сводная таблица с результатами анализа для каждого файла.
    """
    from pathlib import Path
    data_path = Path(data_dir)
    files = list(data_path.glob(pattern))[:max_files]
    if not files:
        print(f"Файлы не найдены в {data_dir}")
        return pd.DataFrame()

    results = []
    for file_path in files:
        try:
            print(f"\nОбработка: {file_path.name}")
            ctg = load_spam17_ctg(str(file_path))
            analysis = analyze_ctg(ctg)
            s = analysis.summary
            results.append({
                "file": file_path.name,
                "duration_min": (ctg.t[-1] - ctg.t[0]) / 60.0,
                "baseline_bpm": s.baseline_bpm,
                "baseline_label": s.baseline_label,
                "variability_state": s.variability_state,
                "decels_label": s.decels_label,
                "contractions_label": s.contractions_label,
                "nice_overall": s.nice_overall,
                "nichd_overall": s.nichd_overall,
                "repetitive_fraction": s.repetitive_fraction,
                "n_accelerations": len(analysis.accelerations),
                "n_decelerations": len(analysis.decelerations),
                "n_contractions": len(analysis.uc_segments),
                "n_sinusoidal": len(analysis.sinusoidal),
                "tachysystole_nice": (not analysis.tachysystole.empty and analysis.tachysystole["tachysystole_nice"].any()),
                "hypertonus": not analysis.hypertonus.empty,
                "mhr_artifact": not analysis.mhr_artifact.empty,
            })
        except Exception as e:
            print(f"Ошибка в файле {file_path.name}: {e}")
            results.append({"file": file_path.name, "error": str(e)})

    return pd.DataFrame(results)


def print_category_explainer() -> None:
    """
    Выводит в консоль краткое пояснение по интерпретации лент категорий NICE и ACOG/NICHD.
    """
    print(
        "Ленты категорий — цвета:\n"
        "  NICE: green=normal, orange=suspicious, red=pathological.\n"
        "  ACOG/NICHD: green=Category I, orange=Category II, red=Category III.\n"
        "Критерии: NICE — pathological при любом red или ≥2 amber; ACOG — Cat III при отсутствующей вариабельности с "
        "recurrent late/variable или брадикардии, либо синусоида; Cat I — 110–160 и умеренная вариабельность без recurrent late/variable."
    )


if __name__ == '__main__':
    import sys
    from pathlib import Path

    if len(sys.argv) < 2:
        print("Usage: python example.py <path_to_mat> [ga_weeks]")
        sys.exit(2)

    fp = sys.argv[1]
    ga = 39.0
    if len(sys.argv) >= 3:
        try:
            ga = float(sys.argv[2])
        except Exception:
            pass

    debug = False
    if '--debug' in sys.argv or '-d' in sys.argv:
        debug = True
    try:
        analyze_spam17_file(fp, ga_weeks=ga, show_plots=False, debug=debug)
    except Exception as e:
        print(f"Error: {e}")
        sys.exit(3)
