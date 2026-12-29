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

import type { Children } from "@alloy-js/core";
import { For, Show, splitProps } from "@alloy-js/core";
import { SingleLineComment } from "../../core/components/single-line-comment";
import type { SourceFileProps } from "../../core/components/source-file";
import { SourceFile } from "../../core/components/source-file";
import {
  HEADER_TEXT_LINE_1,
  HEADER_TEXT_LINE_2
} from "../../core/helpers/header-constants";
import type {
  ComponentProps,
  SourceFileHeaderProps
} from "../../core/types/components";

export type YamlValue =
  string | number | boolean | null | undefined | YamlData | YamlValue[];

export interface YamlData {
  [key: string]: YamlValue;
}

function toYamlKey(key: string): string {
  return /^[a-z_][\w-]*$/i.test(key) &&
    !/^(?:true|false|null|yes|no|on|off|y|n)$/i.test(key)
    ? key
    : JSON.stringify(key);
}

/**
 * Converts a value to block-style YAML lines. Scalars are emitted as JSON, which is valid YAML and avoids ambiguous plain strings.
 */
function toYamlLines(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.length > 0
      ? value.flatMap(item =>
          toYamlLines(item).map((line, i) => `${i === 0 ? "- " : "  "}${line}`)
        )
      : ["[]"];
  }

  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).filter(
      ([, item]) => item !== undefined
    );

    return entries.length > 0
      ? entries.flatMap(([key, item]) => {
          const lines = toYamlLines(item);

          return typeof item === "object" &&
            item !== null &&
            lines[0] !== "{}" &&
            lines[0] !== "[]"
            ? [`${toYamlKey(key)}:`, ...lines.map(line => `  ${line}`)]
            : [`${toYamlKey(key)}: ${lines[0]}`];
        })
      : ["{}"];
  }

  return [JSON.stringify(value) ?? "null"];
}

interface YamlFileDataProps {
  data: YamlData;
}

function YamlFileData(props: YamlFileDataProps) {
  return (
    <>
      <For each={toYamlLines(props.data)} hardline>
        {line => line}
      </For>
      <hbr />
    </>
  );
}

export type YamlFileProps = Omit<SourceFileProps, "filetype"> &
  ComponentProps & {
    header?: Children;
    data?: YamlData;
  };

/**
 * A base component representing a Powerlines generated YAML source file.
 *
 * @remarks
 * The file content can be provided either through the `data` prop, which accepts a nested object representing the YAML structure, or through the `children` prop, which allows for custom YAML content to be rendered. The `header` prop can be used to provide custom header content for the YAML file, which is rendered above the generated file header warning and generation comment.
 *
 * @param props - The properties for the source file.
 * @returns The rendered source file component.
 */
export function YamlFile(props: YamlFileProps) {
  const [{ children, path, data, header }, rest] = splitProps(props, [
    "children",
    "path",
    "data",
    "header"
  ]);

  return (
    <SourceFile
      {...rest}
      path={path}
      header={<YamlFileHeader>{header}</YamlFileHeader>}
      filetype="yaml">
      <Show when={Boolean(data)}>
        <YamlFileData data={data ?? {}} />
      </Show>
      <Show when={Boolean(children)}>
        <>
          {children}
          <hbr />
        </>
      </Show>
    </SourceFile>
  );
}

/**
 * Renders the header for a Powerlines YAML source file.
 *
 * @param props - The properties for the source file header.
 * @returns The rendered source file header.
 */
export function YamlFileHeader(props: SourceFileHeaderProps) {
  const { children } = props;

  return (
    <>
      <Show when={Boolean(children)}>
        <>
          {children}
          <hbr />
        </>
      </Show>
      <SingleLineComment variant="yaml">{HEADER_TEXT_LINE_1}</SingleLineComment>
      <hbr />
      <SingleLineComment variant="yaml">{HEADER_TEXT_LINE_2}</SingleLineComment>
      <hbr />
    </>
  );
}
