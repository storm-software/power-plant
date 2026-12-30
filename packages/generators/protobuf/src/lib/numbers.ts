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

/**
 * A range of numbers. The end is exclusive.
 */
export interface Range {
  start: number;
  end: number;
}

/**
 * The numbers and reservations of a message or enum in an existing file.
 */
export interface Previous {
  numbers: Map<string, number>;
  reservedRanges: Range[];
  reservedNames: string[];
}

export interface NumberOptions {
  /**
   * The names to number, with the number that was explicitly set, if any.
   */
  entries: { name: string; explicit?: number }[];

  previous?: Previous;

  /**
   * The lowest number that can be set explicitly. Assigned numbers start at 1.
   */
  min: number;

  /**
   * The end of the valid numbers. The end is exclusive.
   */
  end: number;

  /**
   * Ranges that can never be used.
   */
  forbidden?: Range[];

  /**
   * Fails with the location of the message or enum.
   */
  fail: (message: string) => never;
}

const findRange = (ranges: Range[], number: number) =>
  ranges.find(range => number >= range.start && number < range.end);

/**
 * Assigns a number to each name, in the order of explicit numbers, numbers from the existing file, and unused numbers.
 *
 * @remarks
 * Numbers identify values in encoded data, so a number is never used again for another name.
 */
export function assignNumbers(options: NumberOptions): Map<string, number> {
  const { entries, previous, min, end, forbidden = [], fail } = options;
  const reserved = previous?.reservedRanges ?? [];
  const numbers = new Map<string, number>();
  const names = new Map<number, string>();
  const assign = (name: string, number: number) => {
    const other = names.get(number);
    if (other !== undefined) {
      fail(`"${other}" and "${name}" both use the number ${number}.`);
    }

    numbers.set(name, number);
    names.set(number, name);
  };

  for (const { name, explicit } of entries) {
    if (explicit === undefined) {
      continue;
    }

    if (
      !Number.isInteger(explicit) ||
      explicit < min ||
      explicit >= end ||
      findRange(forbidden, explicit)
    ) {
      fail(`"${name}" can not use the number ${explicit}.`);
    }

    if (findRange(reserved, explicit)) {
      fail(
        `"${name}" can not use the number ${explicit}, because the existing file reserves it.`
      );
    }

    assign(name, explicit);
  }

  for (const { name } of entries) {
    const number = previous?.numbers.get(name);
    if (!numbers.has(name) && number !== undefined) {
      assign(name, number);
    }
  }

  // Starts after every number the existing file has used, because a gap can belong to a field that was removed by hand.
  let next = Math.max(
    0,
    ...(previous?.numbers.values() ?? []),
    ...reserved.filter(range => range.end < end).map(range => range.end - 1)
  );
  for (const { name } of entries) {
    if (numbers.has(name)) {
      continue;
    }

    next += 1;
    for (;;) {
      const range = findRange(reserved, next) ?? findRange(forbidden, next);
      if (range) {
        next = range.end;
      } else if (names.has(next)) {
        next += 1;
      } else {
        break;
      }
    }

    if (next >= end) {
      fail(`There is no unused number left for "${name}".`);
    }

    assign(name, next);
  }

  return numbers;
}

/**
 * Collects the numbers and names that must stay unused, from earlier reservations and everything that was removed.
 */
export function collectReserved(
  numbers: Map<string, number>,
  previous?: Previous
): { ranges: Range[]; names: string[] } {
  const used = new Set(numbers.values());
  const ranges: Range[] = [];
  for (const range of [
    ...(previous?.reservedRanges ?? []),
    ...[...(previous?.numbers.values() ?? [])]
      .filter(number => !used.has(number))
      .map(number => ({ start: number, end: number + 1 }))
  ].sort((a, b) => a.start - b.start)) {
    const last = ranges.at(-1);
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      ranges.push({ ...range });
    }
  }

  return {
    ranges,
    names: [
      ...new Set([
        ...(previous?.reservedNames ?? []),
        ...(previous?.numbers.keys() ?? [])
      ])
    ].filter(name => !numbers.has(name))
  };
}
