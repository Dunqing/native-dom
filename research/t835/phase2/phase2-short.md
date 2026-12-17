### vueuse-forks
| side | rounds | wall s median | wall / base per round | wall ratio median | tree CPU s median | CPU ratio median | peak PSS MB median | passed |
|---|---:|---:|---|---:|---:|---:|---:|---|
| base-happy-dom | 3 | 26.53 | 1.000, 1.000, 1.000 | 1.000 | 84.8 | 1.000 | 526 | 900/932 |
| aa-happy-dom | 3 | 25.60 | 0.965, 1.031, 0.999 | 0.999 | 82.1 | 1.003 | 527 | 900/932 |
| p1-happy-dom | 3 | 23.70 | 0.893, 0.932, 0.970 | 0.932 | 75.6 | 0.943 | 569 | 900/932 |
| p2-happy-dom | 3 | 26.15 | 0.986, 1.064, 0.961 | 0.986 | 83.4 | 0.983 | 527 | 900/932 |
| p3-happy-dom | 3 | 23.68 | 0.893, 0.938, 0.936 | 0.936 | 76.7 | 0.952 | 536 | 900/932 |
| base-native-dom | 3 | 21.64 | 1.000, 1.000, 1.000 | 1.000 | 63.4 | 1.000 | 538 | 925/932 |
| aa-native-dom | 3 | 21.55 | 0.990, 0.892, 0.996 | 0.990 | 59.5 | 0.935 | 536 | 925/932 |
| p1-native-dom | 3 | 19.26 | 0.880, 0.891, 0.944 | 0.891 | 56.0 | 0.889 | 546 | 925/932 |
| p2-native-dom | 3 | 20.23 | 0.920, 0.959, 0.977 | 0.959 | 58.6 | 0.956 | 548 | 925/932 |
| p3-native-dom | 3 | 18.64 | 0.851, 0.883, 0.917 | 0.883 | 54.1 | 0.882 | 538 | 925/932 |

### preact-threads
| side | rounds | wall s median | wall / base per round | wall ratio median | tree CPU s median | CPU ratio median | peak PSS MB median | passed |
|---|---:|---:|---|---:|---:|---:|---:|---|
| base-native-dom | 5 | 8.90 | 1.000, 1.000, 1.000, 1.000, 1.000 | 1.000 | 27.3 | 1.000 | 308 | 1486/1497 |
| aa-native-dom | 5 | 9.00 | 1.000, 1.011, 1.012, 1.169, 0.894 | 1.011 | 27.8 | 1.014 | 338 | 1486/1497 |
| p1-native-dom | 5 | 8.60 | 0.901, 0.989, 1.036, 1.048, 0.872 | 0.989 | 26.7 | 1.011 | 310 | 1486/1497 |
| p2-native-dom | 5 | 8.80 | 0.989, 0.989, 0.976, 1.036, 0.968 | 0.989 | 27.2 | 0.989 | 318 | 1486/1497 |
| p3-native-dom | 5 | 9.30 | 1.066, 1.090, 0.964, 1.120, 0.989 | 1.066 | 28.9 | 1.072 | 306 | 1486/1497 |

### vueuse-realm
| side | rounds | wall s median | wall / base per round | wall ratio median | tree CPU s median | CPU ratio median | peak PSS MB median | passed |
|---|---:|---:|---|---:|---:|---:|---:|---|
| base-native-dom | 3 | 9.36 | 1.000, 1.000, 1.000 | 1.000 | 24.7 | 1.000 | 804 | 925/932 |
| aa-native-dom | 3 | 9.16 | 1.027, 0.959, 0.898 | 0.959 | 23.8 | 0.947 | 778 | 925/932 |
| p2-native-dom | 3 | 9.33 | 0.997, 1.013, 0.921 | 0.997 | 24.3 | 0.981 | 838 | 925/932 |

### preact-realm
| side | rounds | wall s median | wall / base per round | wall ratio median | tree CPU s median | CPU ratio median | peak PSS MB median | passed |
|---|---:|---:|---|---:|---:|---:|---:|---|
| base-native-dom | 5 | 4.50 | 1.000, 1.000, 1.000, 1.000, 1.000 | 1.000 | 14.2 | 1.000 | 543 | 1486/1497 |
| aa-native-dom | 5 | 4.20 | 0.955, 0.952, 0.939, 0.978, 0.875 | 0.952 | 13.0 | 0.934 | 587 | 1486/1497 |
| p2-native-dom | 5 | 4.40 | 0.955, 0.976, 0.898, 1.067, 0.958 | 0.958 | 13.6 | 0.931 | 567 | 1486/1497 |

### bus-threads
| side | rounds | wall s median | wall / base per round | wall ratio median | tree CPU s median | CPU ratio median | peak PSS MB median | passed |
|---|---:|---:|---|---:|---:|---:|---:|---|
| base-native-dom | 2 | 170.40 | 1.000, 1.000 | 1.000 | 496.7 | 1.000 | 1481 | 10169/10644 |
| aa-native-dom | 2 | 170.60 | 1.026, 0.977 | 1.002 | 498.9 | 1.005 | 1448 | 10169/10644 |
| p1-native-dom | 2 | 163.30 | 0.986, 0.932 | 0.959 | 474.9 | 0.957 | 1460 | 10169/10644 |
| p2-native-dom | 2 | 165.30 | 1.012, 0.929 | 0.971 | 479.1 | 0.965 | 1442 | 10169/10644 |
| p3-native-dom | 2 | 162.80 | 0.981, 0.931 | 0.956 | 470.5 | 0.948 | 1434 | 10169/10644 |

