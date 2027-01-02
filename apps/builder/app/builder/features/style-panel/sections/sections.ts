import type { ReactNode } from "react";
import * as layout from "./layout/layout";
import * as flexChild from "./flex-child/flex-child";
import * as gridChild from "./grid-child/grid-child";
import * as listItem from "./list-item";
import * as space from "./space/space";
import * as size from "./size/size";
import * as position from "./position/position";
import * as typography from "./typography/typography";
import * as backgrounds from "./backgrounds/backgrounds";
import * as borders from "./borders/borders";
import * as boxShadows from "./box-shadows/box-shadows";
import * as filter from "./filter/filter";
import * as transitions from "./transitions/transitions";
import * as animations from "./animations/animations";
import * as keyframes from "./keyframes/keyframes";
import * as outline from "./outline/outline";
import * as advanced from "./advanced/advanced";
import * as textShadows from "./text-shadows/text-shadows";
import * as backdropFilter from "./backdrop-filter/backdrop-filter";
import * as transforms from "./transforms/transforms";
import type { CssProperty } from "@webstudio-is/css-engine";

export const sections = new Map<
  string,
  {
    label: string;
    properties: CssProperty[];
    Section: () => ReactNode;
  }
>([
  ["layout", layout],
  ["flexChild", flexChild],
  ["gridChild", gridChild],
  ["listItem", listItem],
  ["space", space],
  ["size", size],
  ["position", position],
  ["typography", typography],
  ["textShadows", textShadows],
  ["backgrounds", backgrounds],
  ["borders", borders],
  ["boxShadows", boxShadows],
  ["filter", filter],
  ["backdropFilters", backdropFilter],
  ["transitions", transitions],
  ["animations", animations],
  ["keyframes", keyframes],
  ["transforms", transforms],
  ["outline", outline],
  ["advanced", advanced],
]);
