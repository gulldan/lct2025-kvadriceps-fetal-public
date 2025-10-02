#pragma once
#include <Eigen/Dense>
#include <numeric>
#include <cmath>
#include <vector>
#include <algorithm>
#include <stdexcept>

#include "DspFilters/Dsp.h"

namespace ctg {

inline Eigen::VectorXd median_filter(const Eigen::VectorXd& x, int win) {
    if (win <= 0) throw std::invalid_argument("win must be > 0");
    int n = x.size();
    Eigen::VectorXd y(n);
    int half = win / 2;

    std::vector<double> buf;
    buf.reserve(win);

    for (int i = 0; i < n; ++i) {
        int start = std::max(0, i - half);
        int end   = std::min(n, i + half + 1);
        buf.assign(x.data() + start, x.data() + end);
        size_t m = buf.size();
        if (m == 0) { y[i] = NAN; continue; }
        std::nth_element(buf.begin(), buf.begin() + m/2, buf.end());
        double med = buf[m/2];
        if ((m % 2) == 0) {
            double other = *std::max_element(buf.begin(), buf.begin() + m/2);
            med = 0.5 * (med + other);
        }
        y[i] = med;
    }
    return y;
}


inline Eigen::VectorXd gaussian_kernel(int size, double sigma) {
    if (size <= 0) throw std::invalid_argument("size must be > 0");
    if (sigma <= 0.0) sigma = 1.0; 
    Eigen::VectorXd k(size);
    int half = size / 2;
    for (int i = 0; i < size; ++i) {
        double u = i - half;
        k[i] = std::exp(-(u*u) / (2*sigma*sigma));
    }
    double s = k.sum();
    if (s == 0.0) throw std::runtime_error("gaussian kernel sum is zero");
    k /= s;
    return k;
}

struct Peak {
    int index;
    double value;
    double prominence;
    double width;
};

Eigen::VectorXd conv1d_reflect(const Eigen::VectorXd& x, const Eigen::VectorXd& k) {
    int n = x.size(), m = k.size(), half = m / 2;
    Eigen::VectorXd y(n);
    for (int i = 0; i < n; ++i) {
        double acc = 0.0;
        for (int j = 0; j < m; ++j) {
            int idx = i + j - half;
            if (idx < 0) idx = -idx - 1;
            if (idx >= n) idx = 2*n - idx - 1;
            acc += x[idx] * k[j];
        }
        y[i] = acc;
    }
    return y;
}

inline Eigen::VectorXd filtfilt_fir(const Eigen::VectorXd& x, const Eigen::VectorXd& h) {
    Eigen::VectorXd forward = conv1d_reflect(x, h);
    Eigen::VectorXd rev = forward.reverse();
    Eigen::VectorXd backward = conv1d_reflect(rev, h);
    return backward.reverse();
}

inline Eigen::VectorXd iirfiltfilt_cheby2_bandpass(
    const Eigen::VectorXd& x,
    double fs,
    double f1, double f2,
    double ripple_dB = 40.0,
    int order = 4
) {
    Dsp::SimpleFilter <Dsp::ChebyshevII::BandPass <50>, 1> filter;
    filter.setup(order, fs, f1, f2, ripple_dB);

    int n = x.size();
    Eigen::VectorXd forward(n);
    Eigen::VectorXd backward(n);

    std::vector<double> buf(n);
    for (int i = 0; i < n; ++i) buf[i] = x[i];
    double* channels_fwd[1] = { buf.data() };
    filter.reset();
    filter.process(n, channels_fwd);
    for (int i = 0; i < n; ++i) forward[i] = buf[i];

    std::vector<double> buf_rev(n);
    for (int i = 0; i < n; ++i) buf_rev[i] = forward[n-1-i];
    double* channels_rev[1] = { buf_rev.data() };
    filter.reset();
    filter.process(n, channels_rev);
    for (int i = 0; i < n; ++i) backward[i] = buf_rev[n-1-i];

    return backward;
}

inline std::vector<std::pair<int,int>> label_segments(const Eigen::ArrayXi& mask) {
    std::vector<std::pair<int,int>> segs;
    int n = mask.size();
    int start = -1;
    for (int i = 0; i < n; ++i) {
        if (mask[i] && start == -1) {
            start = i;
        } else if (!mask[i] && start != -1) {
            segs.emplace_back(start, i);
            start = -1;
        }
    }
    if (start != -1) segs.emplace_back(start, n);
    return segs;
}

inline double pearson_corr(const Eigen::VectorXd& x, const Eigen::VectorXd& y) {
    if (x.size() != y.size()) throw std::runtime_error("size mismatch");

    double mean_x = x.mean();
    double mean_y = y.mean();

    double num = ((x.array() - mean_x) * (y.array() - mean_y)).sum();
    double den = std::sqrt((x.array() - mean_x).square().sum() *
                           (y.array() - mean_y).square().sum());
    return num / den;
}

inline Eigen::VectorXd rolling_mean(const Eigen::VectorXd& x, int win) {
    int n = x.size();
    Eigen::VectorXd y = Eigen::VectorXd::Constant(n, NAN);
    double s = 0.0;

    for (int i = 0; i < n; ++i) {
        s += x[i];
        if (i >= win) s -= x[i-win];
        if (i >= win-1) y[i] = s / win;
    }
    return y;
}

inline Eigen::VectorXd linear_interpolate(const Eigen::VectorXd& x) {
    Eigen::VectorXd y = x;
    int n = x.size();
    int i = 0;
    while (i < n && std::isnan(y[i])) ++i;
    if (i == n) {
        return y;
    }
    for (int k = 0; k < i; ++k) y[k] = y[i]; 
    for (; i < n; ) {
        if (!std::isnan(y[i])) { ++i; continue; }
        int j = i;
        while (j < n && std::isnan(y[j])) ++j;
        double left = y[i-1];
        double right = (j < n) ? y[j] : left;
        for (int k = i; k < j; ++k) {
            double t = double(k - (i-1)) / double((j) - (i-1)); 
            y[k] = left + t * (right - left);
        }
        i = j;
    }
    return y;
}


} 
