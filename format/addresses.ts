// Where the page of a shader is: the one address of the site that others make themselves (FORMAT.md).

/**
 * The folder of a shader's page in shaders/, not yet percent-encoded: its id. `%` and `#`, which Astro reads as part
 * of an address, and the dot of a name that ends in `.html`, which could be the file of another page, are written as
 * `~` and their code; so is `~`, so that no two ids have one folder.
 */
export const shaderFolder = (id: string): string =>
	id.replace(/[~%#]|\.(?=html(?:\/|$))/gi, character => `~${character.charCodeAt(0).toString(16).toUpperCase()}`);

/** Its address from the top of the site. */
export const shaderPage = (id: string): string => `shaders/${shaderFolder(id).split('/').map(encodeURIComponent).join('/')}/`;
