import type { RoleRequirement } from "@workspace/schema"

export function requirementShapeError(
  key: string,
  dataType: string,
  requirement: RoleRequirement,
  options: string[] | null,
): string | null {
  switch (dataType) {
    case "number":
      return "min" in requirement || "max" in requirement
        ? null
        : `"${key}" takes a range ({ min, max })`
    case "boolean":
      return "equals" in requirement ? null : `"${key}" takes { equals: true | false }`
    case "select":
    case "multi_select": {
      if (!("anyOf" in requirement)) return `"${key}" takes { anyOf: [...] }`
      const unknown = options ? requirement.anyOf.filter((v) => !options.includes(v)) : []
      return unknown.length > 0 ? `"${key}" has no option ${unknown.join(", ")}` : null
    }
    default:
      return "anyOf" in requirement ? null : `"${key}" takes { anyOf: [...] }`
  }
}
