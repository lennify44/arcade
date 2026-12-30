// 42 tracks in 6 chapters. Language: see buildTrack in sim.js
export const CHAPTERS = [
  { id: 'yard', name: 'Home Stadium', line: 'Walls on both sides and a full house watching.' },
  { id: 'quarry', name: 'Sunset Bay', line: 'Slopes, humps and the first jump, all over deep water.' },
  { id: 'cold', name: 'Glacier Ring', line: 'Black ice. The wheel is only a suggestion.' },
  { id: 'night', name: 'Neon District', line: 'Loops between the towers.' },
  { id: 'cloud', name: 'Cloud Works', line: 'Platforms. No rails, no floor, no excuses.' },
  { id: 'orbit', name: 'Upper Deck', line: 'Everything at once, very high up.' },
];
const c = (ch, list) => list.map(([name, t]) => ({ ch, name, t }));
export const TRACKS = [
  ...c(0, [
    ['Green Light', 's50 r45,50 s50 l45,50 s60'],
    ['Double Left', 's100 l30,90 s60 l20,100 s60'],
    ['Slalom', 's50 x-3.3,3 s30 x3.3,3 s36 r28,90 s30 x-3.3,3 s34 x3.3,3 s50'],
    ['Quick Flick', 's80 r22,90 l22,90 r22,90 l22,90 s50'],
    ['Needle Eye', 'w11 s50 x-2.7,3 s30 w7.5 r16,100 s20 l16,100 s16 c12,40 s40'],
    ['The Big U', 's60 r16,180 s40 x-3,3 s30 x3,3 s30 l16,180 s60'],
    ['Stadium Exam', 'w10 s40 r18,110 l18,110 s18 c14,40 s16 x2.5,3 s26 x-2.5,3 s22 w7.5 r16,120 l16,120 r16,120 s50'],
  ]),
  ...c(1, [
    ['Sea Breeze', 's50 p5 s40 r35,80 p0 s30 h3,1.0 s30 l35,80 p-5 s40 p0 s40'],
    ['Tailwind', 's40 > s30 l29,90 s40 > s24 r26,90 s50'],
    ['Short Hop', 's60 > s26 j12 s16 l26,110 s40 > s26 j12 s18 r26,110 s50'],
    ['Switchback', 'p-6 s50 r18,180 s30 l18,180 s30 r18,150 p0 s50'],
    ['Crane Row', 's50 y3.5,2.4 s26 x-3,3 s30 y3.5,2.2 s34 r21,110 s26 y3,2 s50'],
    ['High Dive', 's60 > s25 j18 s22 p-7 r21,110 s16 l19,110 p0 s50'],
    ['Bay Exam', 'p5 s40 l16,180 p0 s20 > s26 j16 s16 r16,110 s20 y3.4,2 s28 > s20 h3,1.4 s14 l16,110 s50'],
  ]),
  ...c(2, [
    ['Thin Ice', 'w14 s50 i1 s20 r60,60 s30 i0 s30 l45,70 s40'],
    ['Swing Gate', 's50 y3.4,3.2 s30 i1 s60 i0 s20 r35,90 s40 y3.4,2.6 s40'],
    ['Slide Rule', 'w14 s50 b12 i1 r50,70 l50,70 r50,70 i0 b0 s26 l22,110 s50'],
    ['Snow Hop', 's50 > s28 j14 s20 r21,90 i1 s30 l34,80 i0 s20 r19,90 s50'],
    ['Cold Shoulder', 'w11 s50 i1 l24,110 s16 i0 r16,110 s16 i1 l24,110 i0 s50'],
    ['Black Glass', 'w11 i1 s60 r30,120 s26 l30,120 s26 r30,90 i0 s50'],
    ['Glacier Exam', 'w13 s40 i1 r33,90 i0 s24 > s28 j15 s20 l21,120 s20 i1 s34 x-3,3 s34 x3,3 s24 i0 r19,120 s20 i1 l36,70 i0 s50'],
  ]),
  ...c(3, [
    ['Round Trip', 's50 r29,90 s24 > s35 o11 s20 l26,110 s50'],
    ['Overpass', 'w12 s40 p8 s34 p0 r26,130 s20 p-8 s36 p0 l24,130 s20 > s24 r24,100 s50'],
    ['Double Loop', 'w12 s50 > s35 o11 s6 r24,120 s26 > s32 o12 s6 l24,150 s50'],
    ['Tight Squeeze', 'w10 s40 x-2.4,3 s28 x2.4,3 s28 l26,100 s22 y2.6,2.2 s28 r26,100 s22 x-2.4,3 s46'],
    ['Wall of Light', 'w12 s50 > s24 b48 l30,170 b0 s10 r17,110 s24 > s24 b48 r30,150 b0 s10 l17,90 s50'],
    ['Late Delivery', 's40 > s30 j20 s14 r16,110 s20 h3,1.5 s14 l16,110 s24 y3,2.2 s50'],
    ['Neon Exam', 's40 l21,100 s24 > s35 o12 s14 r17,130 s24 > s28 j18 s20 y3,2.6 s30 l17,110 s24 x-2.5,3 s40'],
  ]),
  ...c(4, [
    ['No Railing', 'R0 w13 s50 r26,90 s30 l24,100 s50'],
    ['Stepping Stones', 'R0 w14 s50 > s20 g9 s20 r31,80 s20 > s16 g9 s20 l29,90 s34 > s16 g10 s50'],
    ['Sky Bend', 'R0 w13 s70 r21,150 s26 l19,150 s36 r17,90 s50'],
    ['Leap Year', 'R0 w14 s50 > s30 j20 s16 l24,120 s24 r22,90 s20 > s30 j22 s20 r22,90 s50'],
    ['Tightrope', 'R0 w11 s50 w6 r16,110 s20 l16,110 s20 c12,40 w11 s24 r16,110 s50'],
    ['Halfpipe Dream', 'R0 w14 s60 l24,100 s20 > s35 R1 o12 R0 s12 l22,130 s26 > s16 g10 s18 r20,90 s50'],
    ['Cloud Exam', 'R0 w13 s40 l18,110 s24 > s14 g9 s20 r18,120 s20 > s28 j20 s18 x-3,3 s28 w8 l17,100 w12 s50'],
  ]),
  ...c(5, [
    ['Thin Air', 'R0 w13 s40 b22 r30,140 l30,140 b0 s40 > s30 j22 s60'],
    ['Loop Garden', 'w12.5 s45 > s35 o11 s8 l28,100 s16 > s34 o13 s8 l28,100 s50'],
    ['Frozen Bridge', 'R0 w15 s50 i1 s50 i0 s20 l40,80 i1 b8 r70,60 b0 i0 s40 w10 s40 w14 s40'],
    ['Pendulums', 'R0 w13 s60 r24,90 s26 y4.5,2.2 s30 y4.5,1.9 s30 l22,130 s24 y4,2 s50'],
    ['Long Way Down', 'R0 w13 s50 p-7 r26,130 s14 l24,130 p0 s24 > s30 j26 s24 l22,110 s50'],
    ['Everything Road', 'w12.5 s40 > s35 o12 s20 i1 l42,80 i0 s24 > s28 j20 s22 h3,1.2 R0 r30,110 s20 > s14 g9 s30 y3.4,2.5 s50'],
    ['Final Exam', 'R0 w12.5 s40 r26,100 s22 > s28 j22 s22 b20 l29,170 b0 s26 R1 > s36 o12 R0 s16 i1 r42,80 i0 s20 x-3.2,3 s30 x3.2,3 s26 > s14 g10 s20 w8.5 c12,48 w12.5 l26,100 s50'],
  ]),
];
// 30 Dec 2026: these were rebuilt because a student finished half of the old ones at the first try. Saves and links from before (map 1) start them again
export const MAP = 2, REBUILT = [1,2,3,4,5,6,8,9,10,11,12,13,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,36,38,39,40,41];
