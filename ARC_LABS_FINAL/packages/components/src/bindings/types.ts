/**
 * Types of the cross-module bindings (see componentBindings.ts).
 */

/** Real parts become schematic symbols and footprints; prototyping aids only carry connectivity. */
export type ComponentRole = 'part' | 'prototyping';

/** Named value conversions between a library parameter and a simulation model parameter. */
export type ValueTransform =
  /** `#rrggbb` of the lens -> colour name of the LED model (red, green, blue, yellow, white, orange). */
  | 'led-color'
  /** Throw position "1" / "3" (the terminal the common is connected to) -> "a" / "b". */
  | 'spdt-position'
  /** Signed value -> magnitude (threshold voltage of a P-channel MOSFET). */
  | 'magnitude'
  /** Decimal string of a range step ("0.002", the option of a time base knob) -> number. */
  | 'number';

export interface LocalizedNote {
  tr: string;
  en?: string;
}

/** The part is simulated by a model of @notreda/simulation. */
export interface SimulationModelBinding {
  kind: 'model';
  modelId: string;
  /** Model pin ID -> library pin ID. Several model pins may share one library pin. */
  pinMap: Readonly<Record<string, string>>;
  /** Model pins the physical part does not have; they stay unconnected. */
  unconnectedModelPins?: readonly string[];
  /** Library parameter ID -> model parameter name. */
  parameters?: Readonly<Record<string, string>>;
  /** Model parameter name -> value fixed by this part (preset name, polarity, ...). */
  fixed?: Readonly<Record<string, string | number | boolean>>;
  /** Library parameter ID -> value conversion. */
  transforms?: Readonly<Record<string, ValueTransform>>;
  /** Library parameter ID -> environment input of the simulation (temperatureC, illuminanceLux, ...). */
  environment?: Readonly<Record<string, string>>;
  /** Rating field of the simulation (maxVoltage, maxCurrent, ...) -> library rating parameter ID. */
  ratings?: Readonly<Record<string, string>>;
  note?: LocalizedNote;
}

/**
 * The part has no behaviour of its own: its pins are conductors joined by the internal
 * connections of the definition (breadboard strips, jumper wires, pin headers, battery holders).
 */
export interface SimulationConnectivityBinding {
  kind: 'connectivity';
}

export type SimulationBinding = SimulationModelBinding | SimulationConnectivityBinding;

export interface SchematicBinding {
  symbolId: string;
  /** Symbol pin ID -> library pin ID. */
  pinMap: Readonly<Record<string, string>>;
  note?: LocalizedNote;
}

export interface PcbBinding {
  footprintId: string;
  /** "exact": the package of this part. "compatible": usable, with the difference stated in `note`. */
  match: 'exact' | 'compatible';
  /**
   * "off-board": the part is not soldered to the board (a motor, a battery, a bench instrument);
   * the footprint is a row of pads its wires go to. The board then shows the pads, never the part.
   */
  mounting?: 'off-board';
  /**
   * Pad numbers of a board-mounted part that are wire pads: pins that are not soldered to the board
   * (the screw terminals of a module) and have a pad next to the part for the wire that goes to them.
   */
  wirePads?: readonly string[];
  note?: LocalizedNote;
}

/**
 * Which pin numbers the schematic and the PCB use for a part.
 * "symbol": those of the bound symbol (the core library, whose footprints are numbered to match).
 * "part": the pin numbers of the part itself; a bound generic symbol is renumbered accordingly
 * and a generated block symbol carries them. Expansion packages use this.
 */
export type PinNumbering = 'symbol' | 'part';

export interface ComponentBinding {
  role: ComponentRole;
  simulation?: SimulationBinding;
  schematic?: SchematicBinding;
  pcb?: PcbBinding;
  numbering?: PinNumbering;
}
