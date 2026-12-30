/* OpenDraw 3D engine: 3D structure generation, force fields and geometry optimizers.
 * Runs in a page, a Web Worker or Node. Needs OpenChemLib (global OCL, see 3d/ocl.js) for
 * conformer generation and MMFF94; UFF and the optimizers below are OpenDraw's own code.
 * UFF follows Rappe et al., J. Am. Chem. Soc. 1992, 114, 10024, with the parameter table and the
 * atom typing / term conventions of the RDKit implementation (BSD licence), so energies can be compared.
 * MIT licence (OpenDraw). */
(function (root) {
'use strict';
const UFFP = {"H_":[0.354,180.0,2.886,0.044,12.0,0.712,0.0,0.0,4.528,6.9452,0.371],"H_b":[0.46,83.5,2.886,0.044,12.0,0.712,0.0,0.0,4.528,6.9452,0.371],"He4+4":[0.849,90.0,2.362,0.056,15.24,0.098,0.0,0.0,9.66,14.92,1.3],"Li":[1.336,180.0,2.451,0.025,12.0,1.026,0.0,2.0,3.006,2.386,1.557],"Be3+2":[1.074,109.47,2.745,0.085,12.0,1.565,0.0,2.0,4.877,4.443,1.24],"B_3":[0.838,109.47,4.083,0.18,12.052,1.755,0.0,2.0,5.11,4.75,0.822],"B_2":[0.828,120.0,4.083,0.18,12.052,1.755,0.0,2.0,5.11,4.75,0.822],"C_3":[0.757,109.47,3.851,0.105,12.73,1.912,2.119,2.0,5.343,5.063,0.759],"C_R":[0.729,120.0,3.851,0.105,12.73,1.912,0.0,2.0,5.343,5.063,0.759],"C_2":[0.732,120.0,3.851,0.105,12.73,1.912,0.0,2.0,5.343,5.063,0.759],"C_1":[0.706,180.0,3.851,0.105,12.73,1.912,0.0,2.0,5.343,5.063,0.759],"N_3":[0.7,106.7,3.66,0.069,13.407,2.544,0.45,2.0,6.899,5.88,0.715],"N_R":[0.699,120.0,3.66,0.069,13.407,2.544,0.0,2.0,6.899,5.88,0.715],"N_2":[0.685,111.2,3.66,0.069,13.407,2.544,0.0,2.0,6.899,5.88,0.715],"N_1":[0.656,180.0,3.66,0.069,13.407,2.544,0.0,2.0,6.899,5.88,0.715],"O_3":[0.658,104.51,3.5,0.06,14.085,2.3,0.018,2.0,8.741,6.682,0.669],"O_3_z":[0.528,146.0,3.5,0.06,14.085,2.3,0.018,2.0,8.741,6.682,0.669],"O_R":[0.68,110.0,3.5,0.06,14.085,2.3,0.0,2.0,8.741,6.682,0.669],"O_2":[0.634,120.0,3.5,0.06,14.085,2.3,0.0,2.0,8.741,6.682,0.669],"O_1":[0.639,180.0,3.5,0.06,14.085,2.3,0.0,2.0,8.741,6.682,0.669],"F_":[0.668,180.0,3.364,0.05,14.762,1.735,0.0,2.0,10.874,7.474,0.706],"Ne4+4":[0.92,90.0,3.243,0.042,15.44,0.194,0.0,2.0,11.04,10.55,1.768],"Na":[1.539,180.0,2.983,0.03,12.0,1.081,0.0,1.25,2.843,2.296,2.085],"Mg3+2":[1.421,109.47,3.021,0.111,12.0,1.787,0.0,1.25,3.951,3.693,1.5],"Al3":[1.244,109.47,4.499,0.505,11.278,1.792,0.0,1.25,4.06,3.59,1.201],"Si3":[1.117,109.47,4.295,0.402,12.175,2.323,1.225,1.25,4.168,3.487,1.176],"P_3+3":[1.101,93.8,4.147,0.305,13.072,2.863,2.4,1.25,5.463,4.0,1.102],"P_3+5":[1.056,109.47,4.147,0.305,13.072,2.863,2.4,1.25,5.463,4.0,1.102],"P_3+q":[1.056,109.47,4.147,0.305,13.072,2.863,2.4,1.25,5.463,4.0,1.102],"S_3+2":[1.064,92.1,4.035,0.274,13.969,2.703,0.484,1.25,6.928,4.486,1.047],"S_3+4":[1.049,103.2,4.035,0.274,13.969,2.703,0.484,1.25,6.928,4.486,1.047],"S_3+6":[1.027,109.47,4.035,0.274,13.969,2.703,0.484,1.25,6.928,4.486,1.047],"S_R":[1.077,92.2,4.035,0.274,13.969,2.703,0.0,1.25,6.928,4.486,1.047],"S_2":[0.854,120.0,4.035,0.274,13.969,2.703,0.0,1.25,6.928,4.486,1.047],"Cl":[1.044,180.0,3.947,0.227,14.866,2.348,0.0,1.25,8.564,4.946,0.994],"Ar4+4":[1.032,90.0,3.868,0.185,15.763,0.3,0.0,1.25,9.465,6.355,2.108],"K_":[1.953,180.0,3.812,0.035,12.0,1.165,0.0,0.7,2.421,1.92,2.586],"Ca6+2":[1.761,90.0,3.399,0.238,12.0,2.141,0.0,0.7,3.231,2.88,2.0],"Sc3+3":[1.513,109.47,3.295,0.019,12.0,2.592,0.0,0.7,3.395,3.08,1.75],"Ti3+4":[1.412,109.47,3.175,0.017,12.0,2.659,0.0,0.7,3.47,3.38,1.607],"Ti6+4":[1.412,90.0,3.175,0.017,12.0,2.659,0.0,0.7,3.47,3.38,1.607],"V_3+5":[1.402,109.47,3.144,0.016,12.0,2.679,0.0,0.7,3.65,3.41,1.47],"Cr6+3":[1.345,90.0,3.023,0.015,12.0,2.463,0.0,0.7,3.415,3.865,1.402],"Mn6+2":[1.382,90.0,2.961,0.013,12.0,2.43,0.0,0.7,3.325,4.105,1.533],"Fe3+2":[1.27,109.47,2.912,0.013,12.0,2.43,0.0,0.7,3.76,4.14,1.393],"Fe6+2":[1.335,90.0,2.912,0.013,12.0,2.43,0.0,0.7,3.76,4.14,1.393],"Co6+3":[1.241,90.0,2.872,0.014,12.0,2.43,0.0,0.7,4.105,4.175,1.406],"Ni4+2":[1.164,90.0,2.834,0.015,12.0,2.43,0.0,0.7,4.465,4.205,1.398],"Cu3+1":[1.302,109.47,3.495,0.005,12.0,1.756,0.0,0.7,4.2,4.22,1.434],"Zn3+2":[1.193,109.47,2.763,0.124,12.0,1.308,0.0,0.7,5.106,4.285,1.4],"Ga3+3":[1.26,109.47,4.383,0.415,11.0,1.821,0.0,0.7,3.641,3.16,1.211],"Ge3":[1.197,109.47,4.28,0.379,12.0,2.789,0.701,0.7,4.051,3.438,1.189],"As3+3":[1.211,92.1,4.23,0.309,13.0,2.864,1.5,0.7,5.188,3.809,1.204],"Se3+2":[1.19,90.6,4.205,0.291,14.0,2.764,0.335,0.7,6.428,4.131,1.224],"Br":[1.192,180.0,4.189,0.251,15.0,2.519,0.0,0.7,7.79,4.425,1.141],"Kr4+4":[1.147,90.0,4.141,0.22,16.0,0.452,0.0,0.7,8.505,5.715,2.27],"Rb":[2.26,180.0,4.114,0.04,12.0,1.592,0.0,0.2,2.331,1.846,2.77],"Sr6+2":[2.052,90.0,3.641,0.235,12.0,2.449,0.0,0.2,3.024,2.44,2.415],"Y_3+3":[1.698,109.47,3.345,0.072,12.0,3.257,0.0,0.2,3.83,2.81,1.998],"Zr3+4":[1.564,109.47,3.124,0.069,12.0,3.667,0.0,0.2,3.4,3.55,1.758],"Nb3+5":[1.473,109.47,3.165,0.059,12.0,3.618,0.0,0.2,3.55,3.38,1.603],"Mo6+6":[1.467,90.0,3.052,0.056,12.0,3.4,0.0,0.2,3.465,3.755,1.53],"Mo3+6":[1.484,109.47,3.052,0.056,12.0,3.4,0.0,0.2,3.465,3.755,1.53],"Tc6+5":[1.322,90.0,2.998,0.048,12.0,3.4,0.0,0.2,3.29,3.99,1.5],"Ru6+2":[1.478,90.0,2.963,0.056,12.0,3.4,0.0,0.2,3.575,4.015,1.5],"Rh6+3":[1.332,90.0,2.929,0.053,12.0,3.5,0.0,0.2,3.975,4.005,1.509],"Pd4+2":[1.338,90.0,2.899,0.048,12.0,3.21,0.0,0.2,4.32,4.0,1.544],"Ag1+1":[1.386,180.0,3.148,0.036,12.0,1.956,0.0,0.2,4.436,3.134,1.622],"Cd3+2":[1.403,109.47,2.848,0.228,12.0,1.65,0.0,0.2,5.034,3.957,1.6],"In3+3":[1.459,109.47,4.463,0.599,11.0,2.07,0.0,0.2,3.506,2.896,1.404],"Sn3":[1.398,109.47,4.392,0.567,12.0,2.961,0.199,0.2,3.987,3.124,1.354],"Sb3+3":[1.407,91.6,4.42,0.449,13.0,2.704,1.1,0.2,4.899,3.342,1.404],"Te3+2":[1.386,90.25,4.47,0.398,14.0,2.882,0.3,0.2,5.816,3.526,1.38],"I_":[1.382,180.0,4.5,0.339,15.0,2.65,0.0,0.2,6.822,3.762,1.333],"Xe4+4":[1.267,90.0,4.404,0.332,12.0,0.556,0.0,0.2,7.595,4.975,2.459],"Cs":[2.57,180.0,4.517,0.045,12.0,1.573,0.0,0.1,2.183,1.711,2.984],"Ba6+2":[2.277,90.0,3.703,0.364,12.0,2.727,0.0,0.1,2.814,2.396,2.442],"La3+3":[1.943,109.47,3.522,0.017,12.0,3.3,0.0,0.1,2.8355,2.7415,2.071],"Ce6+3":[1.841,90.0,3.556,0.013,12.0,3.3,0.0,0.1,2.774,2.692,1.925],"Pr6+3":[1.823,90.0,3.606,0.01,12.0,3.3,0.0,0.1,2.858,2.564,2.007],"Nd6+3":[1.816,90.0,3.575,0.01,12.0,3.3,0.0,0.1,2.8685,2.6205,2.007],"Pm6+3":[1.801,90.0,3.547,0.009,12.0,3.3,0.0,0.1,2.881,2.673,2.0],"Sm6+3":[1.78,90.0,3.52,0.008,12.0,3.3,0.0,0.1,2.9115,2.7195,1.978],"Eu6+3":[1.771,90.0,3.493,0.008,12.0,3.3,0.0,0.1,2.8785,2.7875,2.227],"Gd6+3":[1.735,90.0,3.368,0.009,12.0,3.3,0.0,0.1,3.1665,2.9745,1.968],"Tb6+3":[1.732,90.0,3.451,0.007,12.0,3.3,0.0,0.1,3.018,2.834,1.954],"Dy6+3":[1.71,90.0,3.428,0.007,12.0,3.3,0.0,0.1,3.0555,2.8715,1.934],"Ho6+3":[1.696,90.0,3.409,0.007,12.0,3.416,0.0,0.1,3.127,2.891,1.925],"Er6+3":[1.673,90.0,3.391,0.007,12.0,3.3,0.0,0.1,3.1865,2.9145,1.915],"Tm6+3":[1.66,90.0,3.374,0.006,12.0,3.3,0.0,0.1,3.2514,2.9329,2.0],"Yb6+3":[1.637,90.0,3.355,0.228,12.0,2.618,0.0,0.1,3.2889,2.965,2.158],"Lu6+3":[1.671,90.0,3.64,0.041,12.0,3.271,0.0,0.1,2.9629,2.4629,1.896],"Hf3+4":[1.611,109.47,3.141,0.072,12.0,3.921,0.0,0.1,3.7,3.4,1.759],"Ta3+5":[1.511,109.47,3.17,0.081,12.0,4.075,0.0,0.1,5.1,2.85,1.605],"W_6+6":[1.392,90.0,3.069,0.067,12.0,3.7,0.0,0.1,4.63,3.31,1.538],"W_3+4":[1.526,109.47,3.069,0.067,12.0,3.7,0.0,0.1,4.63,3.31,1.538],"W_3+6":[1.38,109.47,3.069,0.067,12.0,3.7,0.0,0.1,4.63,3.31,1.538],"Re6+5":[1.372,90.0,2.954,0.066,12.0,3.7,0.0,0.1,3.96,3.92,1.6],"Re3+7":[1.314,109.47,2.954,0.066,12.0,3.7,0.0,0.1,3.96,3.92,1.6],"Os6+6":[1.372,90.0,3.12,0.037,12.0,3.7,0.0,0.1,5.14,3.63,1.7],"Ir6+3":[1.371,90.0,2.84,0.073,12.0,3.731,0.0,0.1,5.0,4.0,1.866],"Pt4+2":[1.364,90.0,2.754,0.08,12.0,3.382,0.0,0.1,4.79,4.43,1.557],"Au4+3":[1.262,90.0,3.293,0.039,12.0,2.625,0.0,0.1,4.894,2.586,1.618],"Hg1+2":[1.34,180.0,2.705,0.385,12.0,1.75,0.0,0.1,6.27,4.16,1.6],"Tl3+3":[1.518,120.0,4.347,0.68,11.0,2.068,0.0,0.1,3.2,2.9,1.53],"Pb3":[1.459,109.47,4.297,0.663,12.0,2.846,0.1,0.1,3.9,3.53,1.444],"Bi3+3":[1.512,90.0,4.37,0.518,13.0,2.47,1.0,0.1,4.69,3.74,1.514],"Po3+2":[1.5,90.0,4.709,0.325,14.0,2.33,0.3,0.1,4.21,4.21,1.48],"At":[1.545,180.0,4.75,0.284,15.0,2.24,0.0,0.1,4.75,4.75,1.47],"Rn4+4":[1.42,90.0,4.765,0.248,16.0,0.583,0.0,0.1,5.37,5.37,2.2],"Fr":[2.88,180.0,4.9,0.05,12.0,1.847,0.0,0.0,2.0,2.0,2.3],"Ra6+2":[2.512,90.0,3.677,0.404,12.0,2.92,0.0,0.0,2.843,2.434,2.2],"Ac6+3":[1.983,90.0,3.478,0.033,12.0,3.9,0.0,0.0,2.835,2.835,2.108],"Th6+4":[1.721,90.0,3.396,0.026,12.0,4.202,0.0,0.0,3.175,2.905,2.018],"Pa6+4":[1.711,90.0,3.424,0.022,12.0,3.9,0.0,0.0,2.985,2.905,1.8],"U_6+4":[1.684,90.0,3.395,0.022,12.0,3.9,0.0,0.0,3.341,2.853,1.713],"Np6+4":[1.666,90.0,3.424,0.019,12.0,3.9,0.0,0.0,3.549,2.717,1.8],"Pu6+4":[1.657,90.0,3.424,0.016,12.0,3.9,0.0,0.0,3.243,2.819,1.84],"Am6+4":[1.66,90.0,3.381,0.014,12.0,3.9,0.0,0.0,2.9895,3.0035,1.942],"Cm6+3":[1.801,90.0,3.326,0.013,12.0,3.9,0.0,0.0,2.8315,3.1895,1.9],"Bk6+3":[1.761,90.0,3.339,0.013,12.0,3.9,0.0,0.0,3.1935,3.0355,1.9],"Cf6+3":[1.75,90.0,3.313,0.013,12.0,3.9,0.0,0.0,3.197,3.101,1.9],"Es6+3":[1.724,90.0,3.299,0.012,12.0,3.9,0.0,0.0,3.333,3.089,1.9],"Fm6+3":[1.712,90.0,3.286,0.012,12.0,3.9,0.0,0.0,3.4,3.1,1.9],"Md6+3":[1.689,90.0,3.274,0.011,12.0,3.9,0.0,0.0,3.47,3.11,1.9],"No6+3":[1.679,90.0,3.248,0.011,12.0,3.9,0.0,0.0,3.475,3.175,1.9],"Lw6+3":[1.698,90.0,3.236,0.011,12.0,3.9,0.0,0.0,3.5,3.2,1.9]}; // label -> [r1, theta0(deg), x1, D1, zeta, Z1, V1, U1, Xi, Hard, Radius]
const PT = [["H",1,1,1],["He",0,0,2],["Li",1,1,1],["Be",2,2,2],["B",3,3,3],["C",4,4,4],["N",3,3,5],["O",2,2,6],["F",1,1,7],["Ne",0,0,8],["Na",1,1,1],["Mg",2,2,2],["Al",3,3,3],["Si",4,4,4],["P",3,3,5],["S",2,2,6],["Cl",1,1,7],["Ar",0,0,8],["K",1,1,1],["Ca",2,2,2],["Sc",-1,-1,3],["Ti",-1,-1,4],["V",-1,-1,5],["Cr",-1,-1,6],["Mn",-1,-1,7],["Fe",-1,-1,8],["Co",-1,-1,9],["Ni",-1,-1,10],["Cu",-1,-1,11],["Zn",-1,-1,2],["Ga",3,3,3],["Ge",4,4,4],["As",3,3,5],["Se",2,2,6],["Br",1,1,7],["Kr",0,0,8],["Rb",1,1,1],["Sr",2,2,2],["Y",-1,-1,3],["Zr",-1,-1,4],["Nb",-1,-1,5],["Mo",-1,-1,6],["Tc",-1,-1,7],["Ru",-1,-1,8],["Rh",-1,-1,9],["Pd",-1,-1,10],["Ag",-1,-1,11],["Cd",-1,-1,2],["In",3,3,3],["Sn",2,2,4],["Sb",3,3,5],["Te",2,2,6],["I",1,1,7],["Xe",0,0,8],["Cs",1,1,1],["Ba",2,2,2],["La",-1,-1,3],["Ce",-1,-1,4],["Pr",-1,-1,3],["Nd",-1,-1,4],["Pm",-1,-1,5],["Sm",-1,-1,6],["Eu",-1,-1,7],["Gd",-1,-1,8],["Tb",-1,-1,9],["Dy",-1,-1,10],["Ho",-1,-1,11],["Er",-1,-1,12],["Tm",-1,-1,13],["Yb",-1,-1,14],["Lu",-1,-1,15],["Hf",-1,-1,4],["Ta",-1,-1,5],["W",-1,-1,6],["Re",-1,-1,7],["Os",-1,-1,8],["Ir",-1,-1,9],["Pt",-1,-1,10],["Au",-1,-1,11],["Hg",-1,-1,2],["Tl",-1,-1,3],["Pb",2,2,4],["Bi",3,3,5],["Po",2,2,6],["At",1,1,7],["Rn",0,0,8],["Fr",1,1,1],["Ra",2,2,2],["Ac",-1,-1,3],["Th",-1,-1,4],["Pa",-1,-1,3],["U",-1,-1,4],["Np",-1,-1,5],["Pu",-1,-1,6],["Am",-1,-1,7],["Cm",-1,-1,8],["Bk",-1,-1,9],["Cf",-1,-1,10],["Es",-1,-1,11],["Fm",-1,-1,12],["Md",-1,-1,13],["No",-1,-1,14],["Lr",-1,-1,15]];     // Z-1 -> [symbol, default valence, first allowed valence, outer electrons]
const DEG = Math.PI / 180;
const SP = 2, SP2 = 3, SP3 = 4, SP3D = 5, SP3D2 = 6, SP2D = 7, S = 1;
const G6 = new Set([8, 16, 34, 52, 84]);

// ---------- molecular graph ----------
// G = {n, Z[], chg[], rad[], x: Float64Array(3n), bonds:[{a,b,o,ar}], nb: [[ [atom,bondIndex], ... ]]}
function graphFromOCL(m) {
  if (m.ensureHelperArrays) m.ensureHelperArrays(root.OCL ? root.OCL.Molecule.cHelperRings : 3);
  const n = m.getAllAtoms(), G = { n, Z: [], chg: [], rad: [], x: new Float64Array(3 * n), bonds: [], nb: [] };
  for (let i = 0; i < n; i++) {
    G.Z.push(m.getAtomicNo(i)); G.chg.push(m.getAtomCharge(i));
    const r = m.getAtomRadical(i); G.rad.push(r === 32 ? 1 : r ? 2 : 0);
    // OpenChemLib keeps y pointing down (screen); flip it so the frame is right-handed as in molfiles
    G.x[3 * i] = m.getAtomX(i); G.x[3 * i + 1] = -m.getAtomY(i); G.x[3 * i + 2] = -m.getAtomZ(i);
    G.nb.push([]);
  }
  for (let b = 0; b < m.getAllBonds(); b++) {
    const a = m.getBondAtom(0, b), c = m.getBondAtom(1, b);
    const bd = { a, b: c, o: m.getBondOrder(b), ar: m.isAromaticBond(b) };
    G.nb[a].push([c, G.bonds.length]); G.nb[c].push([a, G.bonds.length]); G.bonds.push(bd);
  }
  G.rings = [];
  try { const rs = m.getRingSet(); for (let r = 0; r < rs.getSize(); r++) G.rings.push({ atoms: Array.from(rs.getRingAtoms(r)), bonds: Array.from(rs.getRingBonds(r)) }); } catch (e) { /* no ring data */ }
  rdAromaticity(G);
  return G;
}
// Aromaticity with the rules RDKit uses (so UFF atom types and bond orders match it): Hueckel 4n+2 over
// each ring and over pairs of fused rings; exocyclic C=O, C=N... take the electrons of the ring atom.
const ENEG = { 1: 2.2, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98, 14: 1.9, 15: 2.19, 16: 2.58, 17: 3.16, 33: 2.18, 34: 2.55, 35: 2.96, 52: 2.1, 53: 2.66 };
function rdAromaticity(G) {
  if (!G.rings.length) { for (const b of G.bonds) b.ar = false; return; }
  const n = G.n, inRingB = new Uint8Array(G.bonds.length); for (const r of G.rings) for (const b of r.bonds) inRingB[b] = 1;
  const deg = [], tv = [], ev = [];
  for (let i = 0; i < n; i++) { let v = 0, d = 0; for (const [, bi] of G.nb[i]) { const o = G.bonds[bi].o; if (o > 0) { v += o; d++; } } deg.push(d); tv.push(v); }
  const pt = i => PT[G.Z[i] - 1] || ['*', -1, -1, 0];
  const elec = i => { const [, dv, , no] = pt(i); if (dv <= 1) return -1; if (deg[i] > 3) return -1; const nlp = Math.max(no - dv - G.chg[i], 0); let r = (dv - deg[i]) + nlp - G.rad[i]; if (r > 1 && tv[i] - deg[i] > 1) r = 1; return r; };
  for (let i = 0; i < n; i++) {
    const z = G.Z[i]; let e = null; // null = not a candidate
    const mult = G.nb[i].filter(([, bi]) => G.bonds[bi].o >= 2), exo = mult.find(([, bi]) => !inRingB[bi]), cyc = mult.some(([, bi]) => inRingB[bi]);
    const ne = elec(i);
    if (ne < 0) e = null;
    else if (ne === 0) e = exo ? 0 : cyc ? 1 : null;
    else if (ne === 1) { if (exo) e = (ENEG[G.Z[exo[0]]] || 0) > (ENEG[z] || 0) ? 0 : 1; else if (mult.length) e = 1; else if (G.chg[i] === 1) e = 0; else e = null; }
    else { let k = ne; if (exo && (ENEG[G.Z[exo[0]]] || 0) > (ENEG[z] || 0)) k--; e = k % 2 ? 1 : 2; }
    if (e != null) {
      if (z > 18 && z !== 34 && z !== 52) e = null;
      else { const dv = pt(i)[1], dv2 = (PT[z - 1 - G.chg[i]] || [])[1]; if (dv > 0 && dv2 != null && tv[i] > dv2) e = null; }
      if (e != null && G.rad[i] && (z !== 6 || G.chg[i])) e = null;
      if (e != null && tv[i] - deg[i] > 1 && mult.length > 1) e = null;
    }
    ev.push(e);
  }
  const ar = new Uint8Array(G.bonds.length);
  const huckel = atoms => { let s = 0; for (const a of atoms) { if (ev[a] == null) return false; s += ev[a]; } return s >= 2 && (s - 2) % 4 === 0; };
  const R = G.rings.filter(r => r.atoms.length <= 24);
  const isAr = R.map(r => huckel(r.atoms));
  R.forEach((r, k) => { if (isAr[k]) for (const b of r.bonds) ar[b] = 1; });
  for (let a = 0; a < R.length; a++) for (let c = a + 1; c < R.length; c++) {
    if (isAr[a] && isAr[c]) continue; const sh = R[a].bonds.filter(b => R[c].bonds.includes(b)); if (sh.length !== 1) continue;
    const atoms = [...new Set(R[a].atoms.concat(R[c].atoms))]; if (!huckel(atoms)) continue;
    for (const b of R[a].bonds.concat(R[c].bonds)) if (b !== sh[0] || (isAr[a] || isAr[c])) ar[b] = 1;
  }
  G.bonds.forEach((b, i) => { b.ar = !!ar[i]; });
}
function coordsToOCL(G, x, m) { for (let i = 0; i < G.n; i++) { m.setAtomX(i, x[3 * i]); m.setAtomY(i, -x[3 * i + 1]); m.setAtomZ(i, -x[3 * i + 2]); } }
function coordsFromOCL(m, n) { const x = new Float64Array(3 * n); for (let i = 0; i < n; i++) { x[3 * i] = m.getAtomX(i); x[3 * i + 1] = -m.getAtomY(i); x[3 * i + 2] = -m.getAtomZ(i); } return x; }
const sym = z => (PT[z - 1] || ['*'])[0];

// ---------- perception (same rules as RDKit: conjugation, hybridization) ----------
function perceive(G) {
  if (G._p) return G._p;
  const n = G.n, deg = [], tv = [], arA = [], tri = [];
  for (let i = 0; i < n; i++) {
    let v = 0, ar = false, t = false;
    for (const [, bi] of G.nb[i]) { const b = G.bonds[bi]; v += b.o; if (b.ar) ar = true; if (b.o === 3) t = true; }
    deg.push(G.nb[i].filter(([, bi]) => G.bonds[bi].o > 0).length); tv.push(v); arA.push(ar); tri.push(t);
  }
  const pt = i => PT[G.Z[i] - 1] || ['*', -1, -1, 0];
  const elec = i => {
    const [, dv, , no] = pt(i); if (dv <= 1) return -1; const d = deg[i]; if (d > 3) return -1;
    let nlp = Math.max(no - dv - G.chg[i], 0); let r = (dv - d) + nlp - G.rad[i];
    if (r > 1 && tv[i] - d > 1) r = 1; return r;
  };
  const cand = [];
  for (let i = 0; i < n; i++) {
    const [, , vf, no] = pt(i);
    if (!G.chg[i] && vf >= 0 && tv[i] > vf) { cand.push(false); continue; }
    cand.push((G.Z[i] <= 10 || (no !== 5 && no !== 6) || (no === 6 && deg[i] < 2)) && elec(i) > 0);
  }
  const conj = G.bonds.map(b => b.ar);
  for (let i = 0; i < n; i++) {
    if (!cand[i] || deg[i] < 2 || deg[i] > 3) continue;
    for (const [o1, b1] of G.nb[i]) {
      const B1 = G.bonds[b1]; if (!(B1.ar || B1.o >= 2) || !cand[o1]) continue;
      for (const [o2, b2] of G.nb[i]) { if (b2 === b1) continue; if (cand[o2] && deg[o2] <= 3) { conj[b1] = true; conj[b2] = true; } }
    }
  }
  const hasConj = i => G.nb[i].some(([, bi]) => conj[bi]);
  const hyb = [];
  for (let i = 0; i < n; i++) {
    const z = G.Z[i]; let norbs;
    if (z <= 1) norbs = deg[i];
    else if (z >= 89) norbs = deg[i];
    else {
      const no = pt(i)[3], free = no - (tv[i] + G.chg[i]);
      if (tv[i] + no - G.chg[i] < 8) norbs = deg[i] + Math.trunc((free - G.rad[i]) / 2) + G.rad[i];
      else norbs = deg[i] + Math.trunc(free / 2);
    }
    hyb.push(norbs <= 1 ? S : norbs === 2 ? SP : norbs === 3 ? SP2 : norbs === 4 ? ((deg[i] > 3 || !hasConj(i)) ? SP3 : SP2) : norbs === 5 ? SP3D : norbs === 6 ? SP3D2 : 0);
  }
  // fragments
  const frag = new Int32Array(n).fill(-1); let nf = 0;
  for (let s = 0; s < n; s++) { if (frag[s] >= 0) continue; const st = [s]; frag[s] = nf; while (st.length) { const u = st.pop(); for (const [v] of G.nb[u]) if (frag[v] < 0) { frag[v] = nf; st.push(v); } } nf++; }
  return (G._p = { deg, tv, arA, tri, cand, conj, hyb, hasConj, frag, nf });
}

// ---------- UFF atom types ----------
function chargeFlag(G, P, i, key) {
  const z = G.Z[i], tv = P.tv[i], fc = G.chg[i];
  const pick = (want, list) => { for (const w of list) if (tv === w) return '+' + w; return '+' + want; };
  switch (z) {
    case 29: case 47: return key + '+1';
    case 4: case 20: case 25: case 26: case 28: case 46: case 78: return key + '+2';
    case 21: case 24: case 27: case 79: case 89: case 96: case 97: case 98: case 99: case 100: case 101: case 102: case 103: return key + '+3';
    case 2: case 18: case 22: case 36: case 54: case 90: case 91: case 92: case 93: case 94: case 95: return key + '+4';
    case 23: case 41: case 43: case 73: return key + '+5';
    case 42: return key + '+6';
    case 12: return key + '+2';
    case 15: return key + (tv === 3 ? '+3' : '+5');
    case 16: if (P.hyb[i] !== SP2) return key + (tv === 2 ? '+2' : tv === 4 ? '+4' : '+6'); return key;
    case 30: case 34: case 48: case 52: case 80: case 84: return key + '+2';
    case 31: case 33: case 49: case 51: case 81: case 82: case 83: return key + '+3';
    case 75: return key === 'Re6' ? 'Re6+5' : key === 'Re3' ? 'Re3+7' : key;
  }
  if (z >= 57 && z <= 71) return key + '+3';
  void fc; void pick; return key;
}
function uffLabel(G, P, i) {
  const z = G.Z[i]; let key = sym(z); if (key.length === 1) key += '_';
  const [, dv, , no] = PT[z - 1] || ['*', -1, -1, 0];
  if (dv === -1 || (no !== 1 && no !== 7)) {
    if ([12, 13, 14, 15, 50, 51, 52, 81, 82, 83, 84].includes(z)) key += '3';
    else if (z === 80) key += '1';
    else {
      const h = P.hyb[i];
      if (h === SP) key += '1';
      else if (h === SP2) key += ((P.arA[i] || P.hasConj(i)) && (z === 6 || z === 7 || z === 8 || z === 16)) ? 'R' : '2';
      else if (h === SP3) key += '3'; else if (h === SP2D) key += '4'; else if (h === SP3D) key += '5'; else if (h === SP3D2) key += '6';
    }
  }
  return chargeFlag(G, P, i, key);
}
function uffTypes(G) {
  const P = perceive(G), labels = [], params = [], missing = [];
  for (let i = 0; i < G.n; i++) {
    let L = uffLabel(G, P, i), p = UFFP[L];
    if (!p) { // nearest label of the same element (other charge state / hybridization)
      const s0 = sym(G.Z[i]), s = s0.length === 1 ? s0 + '_' : s0; const alt = Object.keys(UFFP).filter(k => k === s0 || k.startsWith(s));
      if (alt.length) { missing.push({ i, label: L, used: alt[0] }); L = alt[0]; p = UFFP[L]; } else missing.push({ i, label: L, used: null });
    }
    labels.push(L); params.push(p || null);
  }
  return { labels, params, missing, P };
}

// ---------- UFF force field ----------
const LAMBDA = 0.1332, GK = 332.06;
function restLen(bo, pi, pj) {
  const ri = pi[0], rj = pj[0], rBO = -LAMBDA * (ri + rj) * Math.log(bo), Xi = pi[8], Xj = pj[8];
  const rEN = ri * rj * (Math.sqrt(Xi) - Math.sqrt(Xj)) ** 2 / (Xi * ri + Xj * rj); return ri + rj + rBO - rEN;
}
function bondK(r0, pi, pj) { return 2 * GK * pi[5] * pj[5] / (r0 * r0 * r0); }
function angleK(th0, bo12, bo23, p1, p2, p3) {
  const c = Math.cos(th0), r12 = restLen(bo12, p1, p2), r23 = restLen(bo23, p2, p3);
  const r13 = Math.sqrt(r12 * r12 + r23 * r23 - 2 * r12 * r23 * c), beta = 2 * GK / (r12 * r23);
  const pre = beta * p1[5] * p3[5] / r13 ** 5, rT = r12 * r23; return pre * rT * (3 * rT * (1 - c * c) - r13 * r13 * c);
}
const eq17 = (bo, p2, p3) => 5 * Math.sqrt(p2[7] * p3[7]) * (1 + 4.18 * Math.log(bo));
function inRing(G, i, size) {
  if (size === 3) { const nb = G.nb[i].map(x => x[0]); for (let a = 0; a < nb.length; a++) for (let b = a + 1; b < nb.length; b++) if (G.nb[nb[a]].some(x => x[0] === nb[b])) return true; return false; }
  if (size === 4) { const nb = G.nb[i].map(x => x[0]); for (let a = 0; a < nb.length; a++) for (let b = a + 1; b < nb.length; b++) { const s = new Set(G.nb[nb[a]].map(x => x[0])); for (const [d] of G.nb[nb[b]]) if (d !== i && s.has(d) && !nb.includes(d)) return true; } return false; }
  return false;
}
function buildUFF(G, opts) {
  opts = opts || {};
  const T = uffTypes(G), P = T.P, prm = T.params, n = G.n;
  const bo = b => b.ar ? 1.5 : b.o;
  const ff = { n, labels: T.labels, missing: T.missing, bonds: [], angles: [], tors: [], invs: [], vdw: [] };
  for (const b of G.bonds) { if (b.o <= 0 || !prm[b.a] || !prm[b.b]) continue; const r0 = restLen(bo(b), prm[b.a], prm[b.b]); ff.bonds.push([b.a, b.b, r0, bondK(r0, prm[b.a], prm[b.b])]); }
  const bondBetween = (i, j) => { for (const [o, bi] of G.nb[i]) if (o === j) return G.bonds[bi]; return null; };
  for (let j = 0; j < n; j++) {
    if (!prm[j] || G.nb[j].length < 2) continue; const h = P.hyb[j];
    const nb = G.nb[j];
    for (let a = 0; a < nb.length; a++) for (let c = a + 1; c < nb.length; c++) {
      const i = nb[a][0], k = nb[c][0]; if (!prm[i] || !prm[k]) continue;
      let order = 0;
      if (h === SP) order = 1;
      else if (h === SP2) {
        order = 3;
        if (inRing(G, j, 3)) { const ri = inRing(G, i, 3), rk = inRing(G, k, 3); if (ri !== rk) order = 30; else if (ri && rk) order = 35; }
        else if (inRing(G, j, 4)) { const ri = inRing(G, i, 4), rk = inRing(G, k, 4); if (ri !== rk) order = 40; else if (ri && rk) order = 45; }
      } else if (h === SP3D2) order = 4;
      let th0 = prm[j][1] * DEG;
      if (order >= 30) { th0 = { 30: 150, 35: 60, 40: 135, 45: 90 }[order] * DEG; order = 0; }
      const kA = angleK(th0, bo(G.bonds[nb[a][1]]), bo(G.bonds[nb[c][1]]), prm[i], prm[j], prm[k]);
      let C0 = 0, C1 = 0, C2 = 0;
      if (order === 0) { const s = Math.sin(th0), c0 = Math.cos(th0); C2 = 1 / (4 * Math.max(s * s, 1e-8)); C1 = -4 * C2 * c0; C0 = C2 * (2 * c0 * c0 + 1); }
      ff.angles.push([i, j, k, kA, order, th0, C0, C1, C2]);
    }
  }
  // 1-2 and 1-3 pairs are excluded from van der Waals
  const excl = new Set(), key = (i, j) => i < j ? i * n + j : j * n + i;
  for (let j = 0; j < n; j++) { const nb = G.nb[j].map(x => x[0]); for (const i of nb) excl.add(key(i, j)); for (let a = 0; a < nb.length; a++) for (let c = a + 1; c < nb.length; c++) excl.add(key(nb[a], nb[c])); }
  const fragsApart = opts.interfrag !== true;
  for (let i = 0; i < n; i++) { if (!prm[i]) continue; for (let j = i + 1; j < n; j++) {
    if (!prm[j] || excl.has(key(i, j)) || (fragsApart && P.frag[i] !== P.frag[j])) continue;
    const xij = Math.sqrt(prm[i][2] * prm[j][2]), Dij = Math.sqrt(prm[i][3] * prm[j][3]); ff.vdw.push([i, j, xij, Dij, 10 * xij]); } }
  // torsions about bonds between non-terminal atoms that are not part of a triple bond
  for (const b of G.bonds) {
    const j = b.a, k = b.b; if (b.o <= 0 || !prm[j] || !prm[k]) continue;
    if (G.nb[j].length < 2 || G.nb[k].length < 2 || P.tri[j] || P.tri[k]) continue;
    const hj = P.hyb[j], hk = P.hyb[k]; if (!((hj === SP2 || hj === SP3) && (hk === SP2 || hk === SP3))) continue;
    const bo23 = bo(b), here = [];
    for (const [i, bi1] of G.nb[j]) { if (i === k) continue; for (const [l, bi2] of G.nb[k]) { if (l === j || bi2 === bi1 || l === i) continue;
      const hasSP2 = P.hyb[i] === SP2 || P.hyb[l] === SP2; const zj = G.Z[j], zk = G.Z[k];
      let V, nn, ct;
      if (hj === SP3 && hk === SP3) { V = Math.sqrt(prm[j][6] * prm[k][6]); nn = 3; ct = -1;
        if (bo23 === 1 && G6.has(zj) && G6.has(zk)) { const V2 = zj === 8 ? 2 : 6.8, V3 = zk === 8 ? 2 : 6.8; V = Math.sqrt(V2 * V3); nn = 2; ct = -1; } }
      else if (hj === SP2 && hk === SP2) { V = eq17(bo23, prm[j], prm[k]); nn = 2; ct = 1; }
      else { V = 1; nn = 6; ct = 1;
        if (bo23 === 1) {
          if ((hj === SP3 && G6.has(zj) && !G6.has(zk)) || (hk === SP3 && G6.has(zk) && !G6.has(zj))) { V = eq17(bo23, prm[j], prm[k]); nn = 2; ct = -1; }
          else if (hasSP2) { V = 2; nn = 3; ct = -1; }
        } }
      here.push([i, j, k, l, V, nn, ct]); } }
    for (const t of here) { t[4] /= here.length; ff.tors.push(t); }
  }
  // inversions (out-of-plane) on trigonal C, N, O and on P, As, Sb, Bi
  for (let j = 0; j < n; j++) {
    const z = G.Z[j]; if (![6, 7, 8, 15, 33, 51, 83].includes(z) || G.nb[j].length !== 3) continue;
    if ((z === 6 || z === 7 || z === 8) && P.hyb[j] !== SP2) continue;
    const nb = G.nb[j].map(x => x[0]); const toO = z === 6 && nb.some(a => G.Z[a] === 8 && P.hyb[a] === SP2);
    let K, C0, C1, C2;
    if (z === 6 || z === 7 || z === 8) { C0 = 1; C1 = -1; C2 = 0; K = toO ? 50 : 6; }
    else { const w0 = { 15: 84.4339, 33: 86.9735, 51: 87.7047, 83: 90 }[z] * DEG; C2 = 1; C1 = -4 * Math.cos(w0); C0 = -(C1 * Math.cos(w0) + C2 * Math.cos(2 * w0)); K = 22 / (C0 + C1 + C2); }
    K /= 3;
    for (const [a, c, d] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) ff.invs.push([nb[a], j, nb[c], nb[d], K, C0, C1, C2]);
  }
  ff.energy = (x, g, parts) => uffEnergy(ff, x, g, parts);
  return ff;
}
function cosY(x, i, j, k, l) {
  const ax = x[3 * i] - x[3 * j], ay = x[3 * i + 1] - x[3 * j + 1], az = x[3 * i + 2] - x[3 * j + 2];
  const bx = x[3 * k] - x[3 * j], by = x[3 * k + 1] - x[3 * j + 1], bz = x[3 * k + 2] - x[3 * j + 2];
  const cx = x[3 * l] - x[3 * j], cy = x[3 * l + 1] - x[3 * j + 1], cz = x[3 * l + 2] - x[3 * j + 2];
  const la = ax * ax + ay * ay + az * az, lb = bx * bx + by * by + bz * bz, lc = cx * cx + cy * cy + cz * cz;
  if (la < 1e-16 || lb < 1e-16 || lc < 1e-16) return 0;
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const s = Math.sqrt(la) * Math.sqrt(lb); nx /= s; ny /= s; nz /= s;
  const ln = nx * nx + ny * ny + nz * nz; if (ln < 1e-16) return 0;
  return (nx * cx + ny * cy + nz * cz) / (Math.sqrt(lc) * Math.sqrt(ln));
}
function invE(x, t) { const c = Math.max(-1, Math.min(1, cosY(x, t[0], t[1], t[2], t[3]))); const s2 = 1 - c * c, s = s2 > 0 ? Math.sqrt(s2) : 0; return t[4] * (t[5] + t[6] * s + t[7] * (2 * s * s - 1)); }
function uffEnergy(ff, x, g, parts) {
  let Eb = 0, Ea = 0, Et = 0, Ei = 0, Ev = 0;
  if (g) g.fill(0);
  for (const [i, j, r0, k] of ff.bonds) {
    const dx = x[3 * i] - x[3 * j], dy = x[3 * i + 1] - x[3 * j + 1], dz = x[3 * i + 2] - x[3 * j + 2], r = Math.sqrt(dx * dx + dy * dy + dz * dz), d = r - r0;
    Eb += 0.5 * k * d * d;
    if (g) { const f = r > 0 ? k * d / r : 0; g[3 * i] += f * dx; g[3 * i + 1] += f * dy; g[3 * i + 2] += f * dz; g[3 * j] -= f * dx; g[3 * j + 1] -= f * dy; g[3 * j + 2] -= f * dz; }
  }
  for (const t of ff.angles) {
    const [i, j, k, kA, ord, th0, C0, C1, C2] = t;
    const ax = x[3 * i] - x[3 * j], ay = x[3 * i + 1] - x[3 * j + 1], az = x[3 * i + 2] - x[3 * j + 2];
    const bx = x[3 * k] - x[3 * j], by = x[3 * k + 1] - x[3 * j + 1], bz = x[3 * k + 2] - x[3 * j + 2];
    const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz);
    let c = (ax * bx + ay * by + az * bz) / (la * lb); c = Math.max(-1, Math.min(1, c));
    const s2 = 1 - c * c, c2 = c * c - s2; let e, dEdc; // energy and dE/dcos
    if (ord === 0) { e = C0 + C1 * c + C2 * c2; dEdc = C1 + 4 * C2 * c; e *= kA; dEdc *= kA; }
    else {
      let cn, dcn; // cos(n theta) as polynomial in c
      if (ord === 1) { cn = -c; dcn = -1; } else if (ord === 2) { cn = c2; dcn = 4 * c; }
      else if (ord === 3) { cn = c * (c * c - 3 * s2); dcn = 12 * c * c - 3; } else { cn = c ** 4 - 6 * c * c * s2 + s2 * s2; dcn = 32 * c * c * c - 16 * c; }
      e = kA * (1 - cn) / (ord * ord); dEdc = -kA * dcn / (ord * ord);
    }
    // RDKit adds a small penalty when a linear/trigonal/square angle is squeezed below ~30 degrees
    let corr = 0, dcorr = 0;
    if (ord && ord < 5 && c > 0.866) { const th = Math.acos(c); corr = Math.exp(-20 * (th - th0 + 0.25)); dcorr = -20 * corr; }
    Ea += e + corr;
    if (g) {
      let dEdcTot = dEdc; if (dcorr) { const s = Math.max(Math.sqrt(s2), 1e-8); dEdcTot += dcorr * (-1 / s); }
      const ia = 1 / la, ib = 1 / lb;
      for (let q = 0; q < 3; q++) {
        const A = [ax, ay, az][q] * ia, B = [bx, by, bz][q] * ib;
        const gi = dEdcTot * (B - c * A) * ia, gk = dEdcTot * (A - c * B) * ib;
        g[3 * i + q] += gi; g[3 * k + q] += gk; g[3 * j + q] -= gi + gk;
      }
    }
  }
  for (const t of ff.tors) {
    const [i, j, k, l, V, nn, ct] = t;
    const b1x = x[3 * j] - x[3 * i], b1y = x[3 * j + 1] - x[3 * i + 1], b1z = x[3 * j + 2] - x[3 * i + 2];
    const b2x = x[3 * k] - x[3 * j], b2y = x[3 * k + 1] - x[3 * j + 1], b2z = x[3 * k + 2] - x[3 * j + 2];
    const b3x = x[3 * l] - x[3 * k], b3y = x[3 * l + 1] - x[3 * k + 1], b3z = x[3 * l + 2] - x[3 * k + 2];
    const mx = b1y * b2z - b1z * b2y, my = b1z * b2x - b1x * b2z, mz = b1x * b2y - b1y * b2x;
    const qx = b2y * b3z - b2z * b3y, qy = b2z * b3x - b2x * b3z, qz = b2x * b3y - b2y * b3x;
    const m2 = mx * mx + my * my + mz * mz, q2 = qx * qx + qy * qy + qz * qz, lb2 = Math.sqrt(b2x * b2x + b2y * b2y + b2z * b2z);
    if (m2 < 1e-20 || q2 < 1e-20) { Et += V / 2 * (1 - ct); continue; }
    const yv = lb2 * (b1x * qx + b1y * qy + b1z * qz), xv = mx * qx + my * qy + mz * qz, phi = Math.atan2(yv, xv);
    Et += V / 2 * (1 - ct * Math.cos(nn * phi));
    if (g) {
      const dE = V / 2 * ct * nn * Math.sin(nn * phi); // dE/dphi
      const f1 = -lb2 / m2, f4 = lb2 / q2;
      const g1x = f1 * mx, g1y = f1 * my, g1z = f1 * mz, g4x = f4 * qx, g4y = f4 * qy, g4z = f4 * qz;
      const p = (b1x * b2x + b1y * b2y + b1z * b2z) / (lb2 * lb2), r = (b3x * b2x + b3y * b2y + b3z * b2z) / (lb2 * lb2);
      const G1 = [g1x, g1y, g1z], G4 = [g4x, g4y, g4z];
      for (let q = 0; q < 3; q++) {
        const d1 = G1[q], d4 = G4[q], d2 = -(1 + p) * d1 + r * d4, d3 = -(d1 + d2 + d4);
        g[3 * i + q] += dE * d1; g[3 * j + q] += dE * d2; g[3 * k + q] += dE * d3; g[3 * l + q] += dE * d4;
      }
    }
  }
  for (const t of ff.invs) {
    Ei += invE(x, t);
    if (g) { const h = 1e-6; for (const a of [t[0], t[1], t[2], t[3]]) for (let q = 0; q < 3; q++) { const o = x[3 * a + q]; x[3 * a + q] = o + h; const ep = invE(x, t); x[3 * a + q] = o - h; const em = invE(x, t); x[3 * a + q] = o; g[3 * a + q] += (ep - em) / (2 * h); } }
  }
  for (const [i, j, xij, D, th] of ff.vdw) {
    const dx = x[3 * i] - x[3 * j], dy = x[3 * i + 1] - x[3 * j + 1], dz = x[3 * i + 2] - x[3 * j + 2], r = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (r > th || r <= 0) continue; const u = xij / r, u6 = u ** 6; Ev += D * (u6 * u6 - 2 * u6);
    if (g) { const f = 12 * D / xij * (u ** 7 - u ** 13) / r; g[3 * i] += f * dx; g[3 * i + 1] += f * dy; g[3 * i + 2] += f * dz; g[3 * j] -= f * dx; g[3 * j + 1] -= f * dy; g[3 * j + 2] -= f * dz; }
  }
  if (parts) Object.assign(parts, { bond: Eb, angle: Ea, torsion: Et, inversion: Ei, vdw: Ev });
  return Eb + Ea + Et + Ei + Ev;
}

// ---------- optimizers ----------
// f(x, g) -> energy (fills gradient g). Returns {x, E, iters, converged, rms}
const CONV = { crude: [0.5, 1e-4], normal: [0.05, 1e-6], tight: [5e-3, 1e-8], vtight: [5e-4, 1e-10] }; // [max |grad| kcal/mol/A, dE]
function rmsOf(g) { let s = 0; for (let i = 0; i < g.length; i++) s += g[i] * g[i]; return Math.sqrt(s / Math.max(1, g.length)); }
function maxOf(g) { let s = 0; for (let i = 0; i < g.length; i++) s = Math.max(s, Math.abs(g[i])); return s; }
function optimize(f, x0, o) {
  o = o || {}; const alg = o.alg || 'lbfgs', [gtol, etol] = CONV[o.conv || 'normal'] || CONV.normal, maxIt = o.maxIt || 2000;
  const N = x0.length, x = Float64Array.from(x0), g = new Float64Array(N), xn = new Float64Array(N), gn = new Float64Array(N), d = new Float64Array(N);
  let E = f(x, g), it = 0, conv = false, step = 0.1;
  const mem = [], M = 10; let gPrevDot = 0, dPrev = null;
  const maxDisp = 0.3; // A per step and atom
  for (; it < maxIt; it++) {
    if (maxOf(g) < gtol) { conv = true; break; }
    // direction
    if (alg === 'sd') { for (let i = 0; i < N; i++) d[i] = -g[i]; }
    else if (alg === 'cg') {
      const gg = g.reduce((s, v) => s + v * v, 0);
      if (!dPrev || it % N === 0) { for (let i = 0; i < N; i++) d[i] = -g[i]; }
      else { let num = 0; for (let i = 0; i < N; i++) num += g[i] * (g[i] - dPrev.g[i]); const beta = Math.max(0, num / gPrevDot); for (let i = 0; i < N; i++) d[i] = -g[i] + beta * dPrev.d[i]; }
      let gd = 0; for (let i = 0; i < N; i++) gd += g[i] * d[i]; if (gd >= 0) for (let i = 0; i < N; i++) d[i] = -g[i];
      gPrevDot = gg;
    } else { // L-BFGS two-loop recursion
      const q = Float64Array.from(g), al = [];
      for (let m = mem.length - 1; m >= 0; m--) { const { s, y, rho } = mem[m]; let a = 0; for (let i = 0; i < N; i++) a += s[i] * q[i]; a *= rho; al[m] = a; for (let i = 0; i < N; i++) q[i] -= a * y[i]; }
      let gam = 1; if (mem.length) { const { s, y } = mem[mem.length - 1]; let sy = 0, yy = 0; for (let i = 0; i < N; i++) { sy += s[i] * y[i]; yy += y[i] * y[i]; } gam = sy / yy; } else gam = 0.01 / Math.max(1e-8, maxOf(g)) * 1;
      for (let i = 0; i < N; i++) q[i] *= gam;
      for (let m = 0; m < mem.length; m++) { const { s, y, rho } = mem[m]; let b = 0; for (let i = 0; i < N; i++) b += y[i] * q[i]; b *= rho; for (let i = 0; i < N; i++) q[i] += s[i] * (al[m] - b); }
      for (let i = 0; i < N; i++) d[i] = -q[i];
      let gd = 0; for (let i = 0; i < N; i++) gd += g[i] * d[i]; if (gd >= 0) { mem.length = 0; for (let i = 0; i < N; i++) d[i] = -g[i] * 0.01 / Math.max(1e-8, maxOf(g)); }
    }
    // limit the largest atom displacement
    let dmax = 0; for (let a = 0; a < N; a += 3) dmax = Math.max(dmax, Math.hypot(d[a], d[a + 1], d[a + 2]));
    let t = alg === 'lbfgs' ? 1 : step / Math.max(dmax, 1e-12); if (t * dmax > maxDisp) t = maxDisp / dmax;
    let gd = 0; for (let i = 0; i < N; i++) gd += g[i] * d[i];
    // backtracking line search (Armijo)
    let En = Infinity, tries = 0;
    for (; tries < 30; tries++) { for (let i = 0; i < N; i++) xn[i] = x[i] + t * d[i]; En = f(xn, gn); if (En <= E + 1e-4 * t * gd) break; t *= 0.5; }
    if (tries >= 30) { if (alg === 'lbfgs' && mem.length) { mem.length = 0; continue; } break; }
    if (alg !== 'lbfgs') step = Math.min(0.5, t * dmax * (tries === 0 ? 1.6 : 1));
    if (alg === 'lbfgs') { const s = new Float64Array(N), y = new Float64Array(N); let sy = 0; for (let i = 0; i < N; i++) { s[i] = xn[i] - x[i]; y[i] = gn[i] - g[i]; sy += s[i] * y[i]; } if (sy > 1e-10) { mem.push({ s, y, rho: 1 / sy }); if (mem.length > M) mem.shift(); } }
    if (alg === 'cg') dPrev = { g: Float64Array.from(g), d: Float64Array.from(d) };
    const dE = E - En; x.set(xn); g.set(gn); E = En;
    if (o.progress && it % 25 === 0) o.progress(it, E);
    if (Math.abs(dE) < etol * Math.max(1, Math.abs(E)) && maxOf(g) < gtol * 10) { conv = true; it++; break; }
  }
  return { x, E, iters: it, converged: conv, rms: rmsOf(g), gmax: maxOf(g) };
}

// ---------- geometry helpers ----------
function kabschRMSD(a, b, idx) { // RMSD of atoms idx after optimal superposition (Horn quaternion)
  const n = idx.length; if (!n) return 0; let ca = [0, 0, 0], cb = [0, 0, 0];
  for (const i of idx) for (let q = 0; q < 3; q++) { ca[q] += a[3 * i + q] / n; cb[q] += b[3 * i + q] / n; }
  const Sm = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let ga = 0, gb = 0;
  for (const i of idx) { const p = [0, 1, 2].map(q => a[3 * i + q] - ca[q]), r = [0, 1, 2].map(q => b[3 * i + q] - cb[q]); for (let u = 0; u < 3; u++) { ga += p[u] * p[u]; gb += r[u] * r[u]; for (let v = 0; v < 3; v++) Sm[u][v] += p[u] * r[v]; } }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = Sm;
  const K = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]];
  const lmax = jacobiMax(K); return Math.sqrt(Math.max(0, (ga + gb - 2 * lmax) / n));
}
function jacobiMax(A) { A = A.map(r => r.slice()); const n = 4; for (let sw = 0; sw < 60; sw++) { let off = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] * A[p][q]; if (off < 1e-18) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(A[p][q]) < 1e-30) continue; const th = (A[q][q] - A[p][p]) / (2 * A[p][q]); const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)); const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; } for (let k = 0; k < n; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; } } }
  return Math.max(A[0][0], A[1][1], A[2][2], A[3][3]); }

// ---------- file writers ----------
function molfile3D(G, x, title, E) {
  const f = (v, w, d) => v.toFixed(d).padStart(w); const L = [(title || '').slice(0, 79), '  OpenDraw          3D' + (E != null ? `                              ${E.toFixed(4)}` : ''), ''];
  L.push(`${String(G.n).padStart(3)}${String(G.bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`);
  const cc = { 3: 1, 2: 2, 1: 3, '-1': 5, '-2': 6, '-3': 7 };
  for (let i = 0; i < G.n; i++) L.push(`${f(x[3 * i], 10, 4)}${f(x[3 * i + 1], 10, 4)}${f(x[3 * i + 2], 10, 4)} ${sym(G.Z[i]).padEnd(3)} 0${String(cc[G.chg[i]] || 0).padStart(3)}  0  0  0  0  0  0  0  0  0  0`);
  for (const b of G.bonds) L.push(`${String(b.a + 1).padStart(3)}${String(b.b + 1).padStart(3)}${String(b.o || 8).padStart(3)}  0`);
  const ch = []; for (let i = 0; i < G.n; i++) if (G.chg[i]) ch.push([i + 1, G.chg[i]]);
  for (let s = 0; s < ch.length; s += 8) { const p = ch.slice(s, s + 8); L.push('M  CHG' + String(p.length).padStart(3) + p.map(([a, c]) => String(a).padStart(4) + String(c).padStart(4)).join('')); }
  L.push('M  END'); return L.join('\n') + '\n';
}
function xyzFile(G, x, title) { const L = [String(G.n), title || '']; for (let i = 0; i < G.n; i++) L.push(`${sym(G.Z[i]).padEnd(2)} ${x[3 * i].toFixed(6).padStart(12)} ${x[3 * i + 1].toFixed(6).padStart(12)} ${x[3 * i + 2].toFixed(6).padStart(12)}`); return L.join('\n') + '\n'; }
function pdbFile(G, x, title) {
  const L = ['COMPND    ' + (title || 'OpenDraw'), 'AUTHOR    GENERATED BY OPENDRAW']; const cnt = {};
  for (let i = 0; i < G.n; i++) { const s = sym(G.Z[i]); cnt[s] = (cnt[s] || 0) + 1; const nm = (s + cnt[s]).slice(0, 4);
    L.push('HETATM' + String(i + 1).padStart(5) + ' ' + nm.padEnd(4) + ' UNL     1    ' + x[3 * i].toFixed(3).padStart(8) + x[3 * i + 1].toFixed(3).padStart(8) + x[3 * i + 2].toFixed(3).padStart(8) + '  1.00  0.00          ' + s.toUpperCase().padStart(2) + (G.chg[i] ? Math.abs(G.chg[i]) + (G.chg[i] > 0 ? '+' : '-') : '')); }
  const nbs = Array.from({ length: G.n }, () => []); for (const b of G.bonds) { nbs[b.a].push(b.b + 1); nbs[b.b].push(b.a + 1); } // the page's graph has no G.nb
  for (let i = 0; i < G.n; i++) { const nb = nbs[i]; for (let s = 0; s < nb.length; s += 4) L.push('CONECT' + String(i + 1).padStart(5) + nb.slice(s, s + 4).map(v => String(v).padStart(5)).join('')); }
  L.push('END'); return L.join('\n') + '\n';
}

// ---------- jobs ----------
const MMFF = { mmff94: 'MMFF94', mmff94s: 'MMFF94s', 'mmff94s+': 'MMFF94s+' };
const STRAT = { systematic: 'STRATEGY_LIKELY_SYSTEMATIC', random: 'STRATEGY_PURE_RANDOM', likely: 'STRATEGY_LIKELY_RANDOM', adaptive: 'STRATEGY_ADAPTIVE_RANDOM' };
const MMFFTOL = { crude: [1e-1, 1e-4], normal: [1e-3, 1e-6], tight: [1e-4, 1e-8], vtight: [1e-5, 1e-10] };
function OCLlib() { const O = root.OCL; if (!O) throw new Error('OpenChemLib (3d/ocl.js) is not loaded'); return O; }
function prepMolecule(molfile, info) {
  const O = OCLlib(); const m = O.Molecule.fromMolfile(molfile); if (!m.getAllAtoms()) throw new Error('empty structure');
  // salts and solvents: keep the largest fragment (the caller is told how many were left out)
  let nf = 1; try { nf = m.getFragments().length; } catch (e) { /* single fragment */ }
  if (nf > 1) { m.stripSmallFragments(false); if (info) info.frags = nf; }
  // stereocentres drawn without a wedge (parity "unknown"): the 3D model has to pick one configuration, so tell the user
  if (info) { m.ensureHelperArrays(O.Molecule.cHelperParities); info.undef = 0; for (let a = 0; a < m.getAllAtoms(); a++) if (m.getAtomicNo(a) !== 7 && m.getAtomParity(a) === 3) info.undef++; }
  m.addImplicitHydrogens(); return m;
}
function unpackGraph(g) { const G = { n: g.n, Z: g.Z, chg: g.chg, rad: g.rad || g.Z.map(() => 0), x: new Float64Array(3 * g.n), bonds: g.bonds.map(b => Object.assign({}, b)), nb: [] };
  for (let i = 0; i < G.n; i++) G.nb.push([]); G.bonds.forEach((b, k) => { G.nb[b.a].push([b.b, k]); G.nb[b.b].push([b.a, k]); }); G.rings = []; return G; }
function heavyIdx(G) { const r = []; for (let i = 0; i < G.n; i++) if (G.Z[i] > 1) r.push(i); return r; }
// Minimize one geometry. method: mmff94 | mmff94s | mmff94s+ | uff. Returns {x, E, iters, converged, ms, parts?}
function minimizeOne(m, G, x, job) {
  const t0 = Date.now(), method = job.method || 'mmff94';
  if (MMFF[method]) {
    const O = OCLlib(); coordsToOCL(G, x, m);
    const ff = new O.ForceFieldMMFF94(m, MMFF[method]); const [gt, ft] = MMFFTOL[job.conv || 'normal'] || MMFFTOL.normal;
    const E0 = ff.getTotalEnergy(); let E = E0;
    if (!job.singlePoint) { ff.minimise({ maxIts: job.maxIt || 4000, gradTol: gt, funcTol: ft }); E = ff.getTotalEnergy(); }
    return { x: coordsFromOCL(m, G.n), E, E0, iters: null, converged: true, ms: Date.now() - t0 };
  }
  if (method === 'uff') {
    const ff = job._uff || (job._uff = buildUFF(G)); const g = new Float64Array(x.length);
    const E0 = ff.energy(x, g);
    const r = job.singlePoint ? { x: Float64Array.from(x), E: E0, iters: 0, converged: true, gmax: maxOf(g) } : optimize(ff.energy, x, { alg: job.opt || 'lbfgs', conv: job.conv, maxIt: job.maxIt });
    const parts = {}; ff.energy(r.x, null, parts);
    return Object.assign(r, { E0, ms: Date.now() - t0, parts, missing: ff.missing });
  }
  throw new Error('unknown method ' + method);
}
// Full job: 3D coordinates from a 2D molfile, conformer search and minimization.
// job = {molfile, method, opt, conv, maxIt, nConf, strategy, step60, window, seed, rmsd, progress(i, n, msg)}
function run(job) {
  const O = OCLlib(), t0 = Date.now(), info = {}; const m = prepMolecule(job.molfile, info);
  const nConf = Math.max(1, Math.min(job.nConf || 1, 500)), out = [], warnings = [];
  const gen = new O.ConformerGenerator(job.seed || 13);
  const strat = O.ConformerGenerator[STRAT[job.strategy || 'likely']];
  const ok = gen.initializeConformers(m, { strategy: strat, maxTorsionSets: Math.max(nConf * 10, 100), use60degreeSteps: !!job.step60 });
  if (!ok) throw new Error('could not generate 3D coordinates');
  let G = null, base = null;
  for (let c = 0; c < nConf; c++) {
    const cm = gen.getNextConformerAsMolecule(null); if (!cm) break;
    if (!G) { G = graphFromOCL(cm); base = cm; }
    const x = coordsFromOCL(cm, G.n);
    let r; try { r = minimizeOne(base, G, x, job); } catch (e) { if (MMFF[job.method]) throw new Error('MMFF: ' + (e && e.message || e)); throw e; }
    out.push(Object.assign(r, { start: c }));
    if (job.progress) job.progress(c + 1, nConf, r.E);
  }
  if (!G) throw new Error('could not generate 3D coordinates');
  if (job._uff && job._uff.missing.length) warnings.push({ k: 'uffParams', atoms: job._uff.missing });
  // sort, remove duplicates (same energy and heavy-atom RMSD below the threshold), keep the energy window
  out.sort((a, b) => a.E - b.E); const hv = heavyIdx(G), keep = [], thr = job.rmsd == null ? 0.3 : job.rmsd;
  for (const r of out) { if (job.window && keep.length && r.E - keep[0].E > job.window) continue; if (keep.some(k => Math.abs(k.E - r.E) < 0.2 && kabschRMSD(k.x, r.x, hv) < thr)) continue; keep.push(r); }
  for (const k of keep) k.rmsd = kabschRMSD(keep[0].x, k.x, hv);
  if (info.frags) warnings.push({ k: 'frags', n: info.frags });
  if (info.undef) warnings.push({ k: 'undef', n: info.undef });
  return { graph: G, conformers: keep, frags: info.frags || 1, tried: out.length, method: job.method || 'mmff94', ms: Date.now() - t0, warnings, uffLabels: job._uff ? job._uff.labels : null };
}
// Re-minimize (or single-point) given 3D coordinates with another method; G from an earlier run.
function reminimize(G, x, job) { const m = MMFF[job.method] ? moleculeFromGraph(G, x) : null; return minimizeOne(m, G, Float64Array.from(x), job); }
function moleculeFromGraph(G, x) { const O = OCLlib(); const m = O.Molecule.fromMolfile(molfile3D(G, x, '')); return m; }
function graphFromMolfile(mb) { const O = OCLlib(); const m = O.Molecule.fromMolfile(mb); const G = graphFromOCL(m); return { G, x: Float64Array.from(G.x), m }; }
function measure(x, ids) {
  const p = i => [x[3 * i], x[3 * i + 1], x[3 * i + 2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.sqrt(dot(a, a));
  if (ids.length === 2) return len(sub(p(ids[0]), p(ids[1])));
  if (ids.length === 3) { const a = sub(p(ids[0]), p(ids[1])), b = sub(p(ids[2]), p(ids[1])); return Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b))))) / DEG; }
  if (ids.length === 4) { const b1 = sub(p(ids[1]), p(ids[0])), b2 = sub(p(ids[2]), p(ids[1])), b3 = sub(p(ids[3]), p(ids[2])); const n1 = cr(b1, b2), n2 = cr(b2, b3); return Math.atan2(len(b2) * dot(b1, n2), dot(n1, n2)) / DEG; }
  return null;
}
const api = { run, reminimize, unpackGraph, minimizeOne, buildUFF, uffTypes, perceive, optimize, graphFromOCL, graphFromMolfile, prepMolecule, molfile3D, xyzFile, pdbFile, kabschRMSD, measure, sym, METHODS: Object.keys(MMFF).concat(['uff']), STRATEGIES: Object.keys(STRAT), CONV: Object.keys(CONV) };
if (typeof module !== 'undefined' && module.exports) module.exports = api; root.OD3D = api;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
