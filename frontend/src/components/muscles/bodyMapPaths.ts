// Точна геометрія із SVG-референсу gemini-svg.svg (viewBox="0 0 580 550").
// Локальна вісь симетрії для кожного виду x=135; права половина дзеркалиться через translate(270,0) scale(-1,1).

export interface MusclePathDef {
  slug: string;
  d: string;
  symmetric: boolean;
  deep?: boolean;
}

export const BODY_SILHOUETTE_PATH = `
  M 135 20
  C 122 20 112 28 110 42
  C 108 49 109 57 112 64
  C 114 69 116 73 116.5 78
  C 116.5 84 115 88 109 92
  C 97 98 84 103 73 108
  C 63 113 58 122 57 132
  C 56.5 140 56 147 52 156
  C 49 164 47.5 174 45 184
  C 40 194 35 206 33.5 220
  C 32.5 230 31.5 238 30 245
  C 26 252 22 260 21.5 270
  C 21 278 24 285 28 286
  C 32 287 36 284 39 278
  C 41 272 41.5 264 43 257
  C 44 252 45 248 47 244
  C 52 236 58 228 63 218
  C 67 210 69.5 200 71 190
  C 74 182 78 175 81 167
  C 83 159 83.5 151 84 146
  C 84.5 154 86 164 89 174
  C 93 182 97 190 99.5 200
  C 99.5 209 98 218 96 226
  C 93 235 89.5 246 87 258
  C 85 268 83 278 80.5 292
  C 78.5 304 78.5 316 80.5 328
  C 82.5 338 85 346 85.5 354
  C 85 362 83.5 369 81.5 376
  C 76.5 386 72 400 72 415
  C 72.5 426 76 436 78.5 449
  C 80.5 460 81.5 471 81.5 482
  C 79.5 492 73 500 67.5 507
  C 64.5 511 64.5 516 68 518
  C 74 520 86 520 93 518
  C 97 516 99 510 98.5 502
  C 98 492 98.5 480 99.5 468
  C 101 454 106 440 110 426
  C 113 414 114 402 111.5 390
  C 109.5 380 110.5 370 114 360
  C 117 350 120 339 123 326
  C 126.5 312 130.5 296 132.5 282
  C 133.5 276 134 273 135 272
  C 136 273 136.5 276 137.5 282
  C 139.5 296 143.5 312 147 326
  C 150 339 153 350 156 360
  C 159.5 370 160.5 380 158.5 390
  C 156 402 157 414 160 426
  C 164 440 169 454 170.5 468
  C 171.5 480 172 492 171.5 502
  C 171 510 173 516 177 518
  C 184 520 196 520 202 518
  C 205.5 516 205.5 511 202.5 507
  C 197 500 190.5 492 188.5 482
  C 188.5 471 189.5 460 191.5 449
  C 194 436 197.5 426 198 415
  C 198 400 193.5 386 188.5 376
  C 186.5 369 185 362 184.5 354
  C 185 346 187.5 338 189.5 328
  C 191.5 316 191.5 304 189.5 292
  C 187 278 185 268 183 258
  C 180.5 246 177 235 174 226
  C 172 218 170.5 209 170.5 200
  C 173 190 177 182 181 174
  C 184 164 185.5 154 186 146
  C 186.5 151 187 159 189 167
  C 192 175 196 182 199 190
  C 200.5 200 203 210 207 218
  C 212 228 218 236 223 244
  C 225 248 226 252 227 257
  C 228.5 264 229 272 231 278
  C 234 284 238 287 242 286
  C 246 285 249 278 248.5 270
  C 248 260 244 252 240 245
  C 238.5 238 237.5 230 236.5 220
  C 235 206 230 194 225 184
  C 222.5 174 221 164 218 156
  C 214 147 213.5 140 213 132
  C 212 122 207 113 197 108
  C 186 103 173 98 161 92
  C 155 88 153.5 84 153.5 78
  C 154 73 156 69 158 64
  C 161 57 162 49 160 42
  C 158 28 148 20 135 20 Z
`;

export const FRONT_GUIDES: string[] = [
  'M 116 69 C 122 77 128 80 135 80 C 142 80 148 77 154 69',
  'M 121 78 L 128 104 M 149 78 L 142 104',
  'M 135 106 C 120 104 102 105 84 111 M 135 106 C 150 104 168 105 186 111',
  'M 135 106 L 135 256',
  'M 32 246 Q 40 245 46 244 M 238 246 Q 230 245 224 244',
  'M 81.5 480 Q 90 478 98.5 478 M 188.5 480 Q 180 478 171.5 478',
];

export const FRONT_KNEE_ELLIPSES = [
  { cx: 98, cy: 360, rx: 8, ry: 9 },
  { cx: 172, cy: 360, rx: 8, ry: 9 },
];

export const BACK_GUIDES: string[] = [
  'M 116 70 C 122 74 148 74 154 70',
  'M 135 76 L 135 246',
  'M 126 242 L 135 256 L 144 242',
  'M 48 184 Q 58 186 67 184 M 222 184 Q 212 186 203 184',
  'M 32 246 Q 40 245 46 244 M 238 246 Q 230 245 224 244',
  'M 85 358 Q 98 362 112 358 M 185 358 Q 172 362 158 358',
  'M 81.5 480 Q 90 478 98.5 478 M 188.5 480 Q 180 478 171.5 478',
];

export const FRONT_MUSCLES: MusclePathDef[] = [
  {
    slug: 'transverse_abdominis',
    symmetric: false,
    deep: true,
    d: 'M 103 189 C 113 184 125 183 135 183 C 145 183 157 184 167 189 L 164 233 C 154 240 144 242 135 242 C 126 242 116 240 106 233 Z',
  },
  {
    slug: 'upper_trapezius',
    symmetric: true,
    d: 'M 116 84 C 106 94 92 101 76 108 C 94 107 110 104 121 99 Z',
  },
  {
    slug: 'upper_chest',
    symmetric: true,
    d: 'M 134 111 C 116 107 98 109 89 114 C 87 117 86 120 86 122 C 102 119 118 119 134 122 Z',
  },
  {
    slug: 'mid_lower_chest',
    symmetric: true,
    d: 'M 134 124 C 117 121 101 121 86 124 C 84 133 86 142 90 147 C 104 151 122 150 134 145 Z',
  },
  {
    slug: 'front_deltoid',
    symmetric: true,
    d: 'M 88 114 C 77 113 70 119 67 129 C 66 138 68 145 72 147 C 79 142 84 133 85 123 Z',
  },
  {
    slug: 'side_deltoid',
    symmetric: true,
    d: 'M 73 110 C 63 116 58 128 58 141 C 60 147 63 149 66 148 C 65 137 65 126 70 116 Z',
  },
  {
    slug: 'biceps_brachii',
    symmetric: true,
    d: 'M 73 148 C 64 152 60 162 60 174 C 61 182 65 186 70 185 C 76 179 80 168 82 155 C 80 149 77 147 73 148 Z',
  },
  {
    slug: 'brachialis',
    symmetric: true,
    d: 'M 59 144 C 53 155 50 168 49 179 C 53 184 57 183 59 179 C 57 169 58 157 63 147 Z',
  },
  {
    slug: 'brachioradialis',
    symmetric: true,
    d: 'M 48 182 C 41 193 36 207 34 224 C 33 234 33 241 34 244 L 40 243 C 42 224 47 205 55 188 Z',
  },
  {
    slug: 'wrist_flexors',
    symmetric: true,
    d: 'M 57 189 C 50 202 45 218 42 236 L 42 243 L 46 243 C 53 229 63 214 68 198 C 64 190 61 188 57 189 Z',
  },
  {
    slug: 'serratus_anterior',
    symmetric: true,
    d: 'M 87 151 L 105 156 L 104 162 L 88 158 Z M 88 161 L 106 165 L 105 171 L 90 168 Z M 91 171 L 106 174 L 105 180 L 94 178 Z',
  },
  {
    slug: 'rectus_abdominis',
    symmetric: true,
    d: 'M 111 154 C 117 152 127 152 133 153 L 133 169 C 127 170 116 170 110 168 C 109 163 109 158 111 154 Z M 110 172 C 116 173 127 173 133 172 L 133 189 C 127 190 117 190 112 188 C 110 183 110 177 110 172 Z M 112 192 C 118 193 128 193 133 192 L 133 210 C 128 211 119 211 114 209 C 112 203 112 198 112 192 Z M 114 213 C 120 214 128 214 133 213 L 133 246 C 129 250 123 248 119 239 C 116 230 114 221 114 213 Z',
  },
  {
    slug: 'obliques',
    symmetric: true,
    d: 'M 96 182 L 108 184 C 109 198 110 212 112 228 L 107 238 C 101 234 96 229 95 224 C 98 216 100.5 207 100.5 199 C 100 192 98 187 96 182 Z',
  },
  {
    slug: 'hip_flexors',
    symmetric: true,
    d: 'M 94 234 L 109 240 C 116 250 120 262 121 271 L 109 266 C 98 258 92 250 90 242 Z',
  },
  {
    slug: 'quadriceps',
    symmetric: true,
    d: 'M 88 260 C 82 278 79 299 80 320 C 81 334 85 344 89 351 C 94 344 96 328 96 308 C 96 287 95 270 88 260 Z M 97 265 C 102 262 108 268 111 282 C 113 302 110 328 103 347 C 98 338 97 315 97 294 C 97 281 97 272 97 265 Z M 113 288 C 119 302 119 322 115 342 C 112 349 107 352 105 347 C 111 331 113 310 113 288 Z',
  },
  {
    slug: 'adductors',
    symmetric: true,
    d: 'M 110 250 L 131 271 C 130 289 126 309 119 327 C 117 312 114 294 111 278 C 109 266 109 258 110 250 Z',
  },
  {
    slug: 'tibialis_anterior',
    symmetric: true,
    d: 'M 86 376 C 80 390 77 410 80 434 C 82 449 85 462 87 472 C 92 460 95 442 95 422 C 95 402 92 387 86 376 Z',
  },
  {
    slug: 'gastrocnemius',
    symmetric: true,
    d: 'M 98 380 C 106 384 112 396 111 413 C 109 426 103 437 97 444 C 98 424 98 400 98 380 Z M 79 384 C 74 394 73 409 76 423 C 77 408 79 395 79 384 Z',
  },
];

export const BACK_MUSCLES: MusclePathDef[] = [
  {
    slug: 'upper_trapezius',
    symmetric: true,
    d: 'M 134 76 L 117 77 L 114 88 C 101 97 86 103 74 109 C 93 114 113 122 134 134 Z',
  },
  {
    slug: 'mid_lower_trapezius',
    symmetric: true,
    d: 'M 134 136 C 122 130 112 125 103 121 L 118 158 C 125 170 130 180 134 186 Z',
  },
  {
    slug: 'rhomboids',
    symmetric: true,
    d: 'M 101 122 C 94 128 89 138 89 149 L 113 156 C 109 143 105 132 101 122 Z',
  },
  {
    slug: 'rear_deltoid',
    symmetric: true,
    d: 'M 85 113 C 74 115 66 123 64 135 C 64 142 66 148 70 150 C 78 144 85 134 88 124 Z',
  },
  {
    slug: 'side_deltoid',
    symmetric: true,
    d: 'M 72 110 C 62 116 57 128 58 142 C 60 147 63 149 65 148 C 63 137 64 126 72 110 Z',
  },
  {
    slug: 'rotator_cuff',
    symmetric: true,
    d: 'M 88 125 C 83 135 79 143 76 149 C 81 153 86 155 88 152 C 88 142 88 133 88 125 Z',
  },
  {
    slug: 'latissimus_dorsi',
    symmetric: true,
    d: 'M 87 155 C 88 166 93 179 99 190 C 102 197 104 206 106 214 C 113 208 119 197 124 185 C 120 174 115 164 112 158 Z',
  },
  {
    slug: 'erector_spinae',
    symmetric: true,
    d: 'M 126 186 L 134 190 L 134 242 C 127 240 120 237 115 232 C 116 218 119 201 126 186 Z',
  },
  {
    slug: 'obliques',
    symmetric: true,
    d: 'M 103 215 L 114 218 C 113 226 112 232 108 235 C 103 232 99 226 98 220 C 100 218 101 216 103 215 Z',
  },
  {
    slug: 'triceps_long_head',
    symmetric: true,
    d: 'M 76 152 C 72 162 67 175 64 185 C 69 187 74 184 78 175 C 81 166 82 156 81 149 Z',
  },
  {
    slug: 'triceps_lateral_medial',
    symmetric: true,
    d: 'M 64 150 C 57 153 53 163 51 174 C 50 180 51 185 55 186 C 59 186 62 184 64 176 C 67 166 68 156 64 150 Z',
  },
  {
    slug: 'wrist_extensors',
    symmetric: true,
    d: 'M 49 186 C 42 197 35 212 33 230 L 33 243 C 38 244 43 244 46 242 C 51 228 60 212 67 195 C 61 188 55 186 49 186 Z',
  },
  {
    slug: 'gluteus_medius_minimus',
    symmetric: true,
    d: 'M 94 234 C 105 234 115 238 124 244 C 114 245 103 248 93 255 C 89 249 90 241 94 234 Z',
  },
  {
    slug: 'gluteus_maximus',
    symmetric: true,
    d: 'M 126 246 C 132 246 134 252 134 261 C 134 272 131 280 124 282 C 108 286 92 281 86 271 C 85 262 88 256 94 253 C 104 248 116 246 126 246 Z',
  },
  {
    slug: 'hamstrings',
    symmetric: true,
    d: 'M 86 276 C 82 294 80 315 83 335 C 86 346 90 353 95 351 C 99 337 101 312 100 286 Z M 102 286 C 103 310 101 335 97 350 C 104 353 111 348 115 337 C 119 318 123 298 124 284 C 115 287 108 287 102 286 Z',
  },
  {
    slug: 'adductors',
    symmetric: true,
    d: 'M 125 284 L 132 276 C 131 292 127 308 122 323 C 122 308 124 295 125 284 Z',
  },
  {
    slug: 'gastrocnemius',
    symmetric: true,
    d: 'M 85 376 C 78 386 73 402 74 419 C 76 426 81 430 86 428 C 90 416 92 396 91 378 Z M 94 378 C 95 397 93 416 89 428 C 95 431 103 426 108 416 C 113 401 110 385 103 377 Z',
  },
  {
    slug: 'soleus',
    symmetric: true,
    d: 'M 76 426 C 79 441 82 456 85 468 L 93 468 C 97 455 102 440 106 424 C 100 430 94 433 88 432 C 83 432 79 429 76 426 Z',
  },
];

export interface L1ZoneCrop {
  view: 'front' | 'back';
  // viewBox в системі координат 580x550
  viewBox: string;
  leafSlugs: string[];
}

export const L1_ZONE_CROPS: Record<string, L1ZoneCrop> = {
  chest: {
    view: 'front',
    viewBox: '55 44 180 180',
    leafSlugs: ['upper_chest', 'mid_lower_chest'],
  },
  back: {
    view: 'back',
    viewBox: '325 50 220 220',
    leafSlugs: [
      'latissimus_dorsi',
      'upper_trapezius',
      'mid_lower_trapezius',
      'rhomboids',
      'erector_spinae',
    ],
  },
  shoulders: {
    view: 'front',
    viewBox: '16 62 140 140',
    leafSlugs: ['front_deltoid', 'side_deltoid', 'rear_deltoid', 'rotator_cuff'],
  },
  arms: {
    view: 'front',
    viewBox: '0 112 152 152',
    leafSlugs: [
      'biceps_brachii',
      'brachialis',
      'triceps_long_head',
      'triceps_lateral_medial',
      'brachioradialis',
      'wrist_flexors',
      'wrist_extensors',
    ],
  },
  core: {
    view: 'front',
    viewBox: '55 108 180 180',
    leafSlugs: [
      'rectus_abdominis',
      'obliques',
      'transverse_abdominis',
      'serratus_anterior',
    ],
  },
  glutes: {
    view: 'back',
    viewBox: '345 168 180 180',
    leafSlugs: ['gluteus_maximus', 'gluteus_medius_minimus'],
  },
  legs: {
    view: 'front',
    viewBox: '15 238 260 260',
    leafSlugs: [
      'quadriceps',
      'hamstrings',
      'adductors',
      'hip_flexors',
      'gastrocnemius',
      'soleus',
      'tibialis_anterior',
    ],
  },
};
