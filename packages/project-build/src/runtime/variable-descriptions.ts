import { parseStaticStringExpression } from "@webstudio-is/expression";
import {
  blockComponent,
  collectionComponent,
  contentBlockDocumentProp,
  coreMetas,
  isAnimationVariableId,
  parseStructuredAssetQueryResourceBody,
  SYSTEM_VARIABLE_ID,
  type DataSource,
  type Instances,
  type Pages,
  type Props,
  type Resources,
  type System,
} from "@webstudio-is/sdk";
import {
  assetsResourceUrl,
  currentDateResourceUrl,
  sitemapResourceUrl,
} from "@webstudio-is/sdk/runtime";
import { findProp } from "./prop-utils";

const systemFields = {
  params: "Values from the dynamic parts of the page path.",
  search: "Query parameters after the ? in the URL.",
  origin: "The site’s protocol, domain, and port, if present.",
  pathname: "The page path, such as /blog/my-post.",
} satisfies Record<keyof System, string>;

const animationFields = {
  progress:
    "Eased progress through the current iteration. Easing can take it below 0 or above 1.",
  currentIteration: "The current iteration, starting at 0.",
  overallProgress: "Progress across all iterations, when available.",
  playState: "idle, running, paused, or finished.",
};

const describeFields = (fields: Record<string, string>) =>
  Object.entries(fields)
    .map(([field, description]) => `${field}: ${description}`)
    .join("\n");

const systemDescription =
  "Information about the current page’s URL.\n" + describeFields(systemFields);
const animationDescription = describeFields(animationFields);

const formVariableDescriptions: Record<string, string> = {
  formData: "Submitted field values from this Form, keyed by input name.",
  browserInfo:
    "Visitor IP address, browser, language, and referrer available to this Form.",
  formState: "The current Form state: initial, success, or error.",
  formProgress:
    "Submission activity, upload byte counts, and selected file details.",
  results:
    "Responses from selected actions, in order. Each includes the resource name, HTTP status code, and response body.",
  errors:
    "Errors from failed actions, in order. Each includes the resource name, HTTP status code, response body, and message.",
};

export const systemResourceDescriptions = {
  "assets-resource":
    "Loads all project assets by default, with optional filters, sorting, pagination, and file content.",
  "sitemap-resource":
    "Resource that loads the sitemap data of the current site.",
  "current-date-resource":
    "Provides current date information (year, month, day) normalized to midnight UTC. Time components are set to 00:00:00 to prevent React hydration errors.",
};

const resultFields = {
  resourceId: "The action’s Resource ID.",
  resourceName: "The action’s Resource name.",
  status: "The HTTP status code.",
  body: "The response body.",
};

const fileFields = {
  name: "The file name.",
  size: "The file size in bytes.",
};

type Fields = {
  [name: string]: string | { description: string; fields: Fields };
};

const formFields: Record<string, Fields> = {
  browserInfo: {
    ip: "The visitor’s IP address, when available.",
    userAgent: "The browser’s user agent string.",
    language: "The visitor’s preferred languages.",
    referrer: "The referring URL without query parameters.",
    pageUrl: "The URL of the page where the Form was submitted.",
  },
  formProgress: {
    status: "pending while the Form submits, otherwise idle.",
    loaded: "Bytes sent for the whole request.",
    total: "Total request size in bytes, or 0 if unknown.",
    files: {
      description: "Files selected for this submission.",
      fields: {
        ...fileFields,
        id: "The file’s identifier.",
        fieldName: "The name of the file input.",
        type: "The file’s MIME type.",
      },
    },
  },
  results: resultFields,
  errors: {
    ...resultFields,
    message: "What went wrong.",
    code: "The Email action’s error code, when available.",
  },
};

const dateFields = {
  iso: "Today at midnight UTC in ISO 8601 format.",
  year: "The year in UTC.",
  month: "The month in UTC, from 1 to 12.",
  day: "The day of the month in UTC.",
  timestamp: "Milliseconds from January 1, 1970 UTC to today at midnight UTC.",
};
const sitemapFields = {
  path: "The page path.",
  lastModified: "The date the site was last updated.",
};

const assetFields = {
  ...fileFields,
  id: "The asset’s ID.",
  url: "The asset’s URL.",
  width: "Image width in pixels.",
  height: "Image height in pixels.",
  description: "The asset’s description.",
  path: "The file path in the project.",
  key: "The file name without its extension.",
  folderId: "The ID of the containing folder.",
  extension: "The file extension.",
  mimeType: "The file’s MIME type.",
  createdAt: "When the asset was created.",
  revision: "The asset’s version.",
  excerpt: "A short preview of the file.",
  properties: "Fields from Markdown frontmatter or JSON.",
  content: {
    description: "The requested file content.",
    fields: {
      encoding: "The text encoding.",
      text: "The file text.",
      range: {
        description: "The requested part of the file.",
        fields: {
          offset: "The starting position in bytes.",
          length: "The number of bytes returned.",
          total: "The full file size in bytes.",
        },
      },
    },
  },
  metadataError: {
    description: "Why the file’s metadata could not be read.",
    fields: {
      code: "The error code.",
      message: "What went wrong.",
      reason: "The cause of the error.",
      line: "The line where the error occurred.",
      column: "The column where the error occurred.",
    },
  },
};

const assetsFields = {
  data: "Matching assets by ID, or a single asset or null for a single result.",
  meta: {
    description: "Information about the query results.",
    fields: {
      totalCount: "The number of matches before pagination.",
      hasMore: "Whether more matches are available.",
    },
  },
};

// Array indexes select an item with the same fields. Object keys, including
// names such as "constructor", must match a declared field at that level.
const describePath = (
  fields: Fields | undefined,
  segments: readonly (string | number)[]
) => {
  let description: string | undefined;
  for (const key of segments) {
    if (typeof key === "number") {
      continue;
    }
    if (!fields || !Object.hasOwn(fields, key)) {
      return;
    }
    const field: Fields[string] = fields[key];
    if (typeof field === "string") {
      return field;
    }
    description = field.description;
    fields = field.fields;
  }
  return description;
};

// Older pages and templates own a system parameter with a project-specific ID
// and an editable name. The page reference distinguishes it from a shadow.
const isPageSystemParameter = (pages: Pages | undefined, id: string) => {
  for (const entries of [pages?.pages, pages?.pageTemplates]) {
    for (const page of entries?.values() ?? []) {
      if (page.systemDataSourceId === id) {
        return true;
      }
    }
  }
  return false;
};

export const getVariableDescription = ({
  variable,
  instances,
  resources,
  props,
  pages,
  segments = [],
}: {
  variable: DataSource;
  instances?: Instances;
  resources?: Resources;
  props?: Props;
  pages?: Pages;
  segments?: readonly (string | number)[];
}) => {
  const { id, description, scopeInstanceId, name } = variable;
  if (description && segments.length === 0) {
    return description;
  }
  if (isAnimationVariableId(id) && scopeInstanceId) {
    if (segments.length === 0) {
      return (
        "Each named animation in this group has four properties.\n" +
        animationDescription
      );
    }
    if (segments.length > 1) {
      return describePath(animationFields, segments.slice(1));
    }
    const action = findProp(props?.values() ?? [], scopeInstanceId, "action");
    if (action?.type === "animationAction") {
      const animation = action.value.animations.find(
        ({ name }) => name?.trim() === segments[0]
      );
      if (animation) {
        return animation.description || animationDescription;
      }
    }
    return;
  }
  if (variable.type === "resource") {
    const resource = resources?.get(variable.resourceId);
    if (resource?.control !== "system") {
      return description;
    }
    switch (parseStaticStringExpression(resource.url)) {
      case assetsResourceUrl: {
        if (segments[0] === "data" && segments.length > 1) {
          const result =
            parseStructuredAssetQueryResourceBody(resource.body)?.result ??
            "many";
          return (
            describePath(
              assetFields,
              segments.slice(result === "many" ? 2 : 1)
            ) ??
            description ??
            assetsFields.data
          );
        }
        return (
          describePath(assetsFields, segments) ??
          description ??
          systemResourceDescriptions["assets-resource"]
        );
      }
      case currentDateResourceUrl:
        return (
          describePath(dateFields, segments) ??
          description ??
          systemResourceDescriptions["current-date-resource"]
        );
      case sitemapResourceUrl:
        return (
          describePath(sitemapFields, segments) ??
          description ??
          systemResourceDescriptions["sitemap-resource"]
        );
    }
    return description;
  }
  const component = instances?.get(scopeInstanceId ?? "")?.component;
  if (
    component === "ResourceForm" &&
    Object.hasOwn(formVariableDescriptions, name)
  ) {
    return (
      describePath(formFields[name], segments) ??
      description ??
      formVariableDescriptions[name]
    );
  }
  if (component === "WebhookForm" && name === "formState") {
    return description ?? formVariableDescriptions.formState;
  }
  if (variable.type !== "parameter") {
    return description;
  }
  if (id === SYSTEM_VARIABLE_ID || isPageSystemParameter(pages, id)) {
    return (
      describePath(systemFields, segments) ?? description ?? systemDescription
    );
  }
  if (component !== blockComponent && component !== collectionComponent) {
    return description;
  }
  for (const prop of props?.values() ?? []) {
    if (
      prop.instanceId !== scopeInstanceId ||
      prop.type !== "parameter" ||
      prop.value !== id
    ) {
      continue;
    }
    if (
      component === blockComponent &&
      prop.name === contentBlockDocumentProp
    ) {
      if (segments[0] === "frontmatter") {
        return "Fields from the document’s frontmatter.";
      }
      return description ?? "The document loaded by this Content Block.";
    }
    if (
      component === collectionComponent &&
      (prop.name === "item" || prop.name === "itemKey")
    ) {
      return description ?? coreMetas[component].props?.[prop.name].description;
    }
  }
  return description;
};
