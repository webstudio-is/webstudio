import type { WsComponentMeta } from "@webstudio-is/sdk";
import { time } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/time.props";

export const meta: WsComponentMeta = {
  category: "localization",
  description:
    "Converts machine-readable date and time to a human-readable format.",
  contentModel: {
    category: "instance",
    children: [],
  },
  presetStyle: {
    time,
  },
  initialProps: [
    "datetime",
    "language",
    "country",
    "dateStyle",
    "timeStyle",
    "timeZone",
    "format",
  ],
  props: {
    ...props,
    datetime: {
      type: "string",
      control: "date",
      required: false,
      contentMode: true,
    },
    language: {
      ...props.language,
      description: "Choose the language for day and month names.",
    },
    country: {
      ...props.country,
      description: "Choose the regional format for dates and times.",
    },
    dateStyle: {
      ...props.dateStyle,
      description: "Choose how much detail to show in the date.",
    },
    timeStyle: {
      ...props.timeStyle,
      description: "Choose how much detail to show in the time.",
    },
    timeZone: {
      required: false,
      control: "timeZone",
      type: "string",
      defaultValue: "UTC",
      options: ["UTC", "visitor"],
      description:
        'Timezone used to display the date. Use "visitor" to display each visitor’s browser timezone after the page loads, or select/type an IANA timezone like "Europe/Berlin".',
    },
    format: {
      ...props.format,
    },
  },
};
