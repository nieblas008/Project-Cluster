import type { ThemeId } from "@cluster/shared";

export type Theme = {
  grass: string;
  floor: string;
  carpet: string;
  room: string;
  lounge: string;
  privateFloor: string;
  wall: string;
  wallTop: string;
  wood: string;
  metal: string;
  accents: [string, string, string, string];
};

export const THEMES: Record<ThemeId, Theme> = {
  costa: {
    grass: "#8fc48b",
    floor: "#dcd6c4",
    carpet: "#a9cdd0",
    room: "#c7dbe0",
    lounge: "#e3cfa6",
    privateFloor: "#c5cfd8",
    wall: "#f3f1ea",
    wallTop: "#3f6f78",
    wood: "#b98354",
    metal: "#5e6f7a",
    accents: ["#2d8c9e", "#e4683c", "#f0b13a", "#5a7fc0"],
  },
  taller: {
    grass: "#9aa88d",
    floor: "#c9c5bd",
    carpet: "#c39a86",
    room: "#b9b9bf",
    lounge: "#cbb193",
    privateFloor: "#b6b2ab",
    wall: "#d9c3b4",
    wallTop: "#7b4a3a",
    wood: "#8f6443",
    metal: "#4b4f55",
    accents: ["#c9552f", "#3f6f8f", "#d9a03a", "#6f8a4a"],
  },
  jardin: {
    grass: "#79b86e",
    floor: "#e4dfca",
    carpet: "#b9d3a4",
    room: "#d3e0c0",
    lounge: "#e6d3ae",
    privateFloor: "#cbdabf",
    wall: "#f5f3e6",
    wallTop: "#4c7a4b",
    wood: "#a5764a",
    metal: "#66756a",
    accents: ["#3f8f58", "#d9744f", "#e8bb45", "#8a6fb5"],
  },
  noche: {
    grass: "#3d5a58",
    floor: "#6d7285",
    carpet: "#56628a",
    room: "#5a6e86",
    lounge: "#7b6a86",
    privateFloor: "#5f667c",
    wall: "#a7acc0",
    wallTop: "#2f3450",
    wood: "#8a6a58",
    metal: "#3b4158",
    accents: ["#54b8c9", "#e27a9b", "#f2c35b", "#8f86e0"],
  },
};
