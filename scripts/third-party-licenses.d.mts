export type ThirdPartyPackage = {
  name: string
  version: string
  license: string
  author: string | null
  homepage: string | null
  /** Licence files inside the package, by path; its own at the top. */
  texts: { path: string; text: string }[]
}
export function packageDir(file: string): string | null
export function packagesOf(files: string[], root?: string): ThirdPartyPackage[]
export function renderLicenses(
  title: string,
  packages: ThirdPartyPackage[]
): string
export function renderNotice(
  sections: { title: string; packages: ThirdPartyPackage[] }[],
  notice: string
): string
export const HEADER: string
