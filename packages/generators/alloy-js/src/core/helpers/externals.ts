/* -------------------------------------------------------------------

                  🗲 Storm Software - Power Plant

 This code was released as part of the Power Plant project. Power Plant
 is maintained by Storm Software under the Apache-2.0 license, and is
 free for commercial and private use. For more information, please visit
 our licensing page at https://stormsoftware.com/licenses/projects/power-plant.

 Website:                  https://stormsoftware.com
 Repository:               https://github.com/storm-software/power-plant
 Documentation:            https://docs.stormsoftware.com/projects/power-plant
 Contact:                  https://stormsoftware.com/contact

 SPDX-License-Identifier:  Apache-2.0

 ------------------------------------------------------------------- */

import type { Binder, SymbolCreator } from "@alloy-js/core";
import { getSymbolCreator, useBinder } from "@alloy-js/core";

const registered = new WeakMap<Binder, Set<SymbolCreator>>();

/**
 * Makes the symbols of external libraries available for reference in the current output.
 *
 * @remarks
 * This does the same as the `externals` prop on the Alloy `Output` component, but can be called from any component. Each library is only registered once per output.
 *
 * @param externals - The external libraries to register.
 */
export function useExternals(externals: SymbolCreator[]) {
  const binder = useBinder();
  if (!binder) {
    return;
  }

  const existing = registered.get(binder) ?? new Set();
  registered.set(binder, existing);

  for (const external of externals) {
    if (!existing.has(external)) {
      existing.add(external);
      getSymbolCreator(external)(binder);
    }
  }
}
