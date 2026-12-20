// The textures a shader reads that no pass draws: its pictures, the camera's, and black.
import type { Image, Job } from '../../format/run.ts';
import { drawCameraPicture } from './camera.ts';

const FACES = 6;
const BLACK = new Uint8Array([0, 0, 0, 255]);

/** Which picture, and whether it is read as a cubemap. */
interface Use {
	ref: string;
	cube: boolean;
}

const keyOf = ({ ref, cube }: Use): string => cube ? `${ref}#cube` : ref;

export class Textures {
	readonly black: WebGLTexture;
	readonly blackCube: WebGLTexture;
	readonly camera: WebGLTexture;
	private readonly gl: WebGL2RenderingContext;
	private readonly pictures = new Map<string, WebGLTexture>();

	constructor(gl: WebGL2RenderingContext) {
		this.gl = gl;
		this.black = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, this.black);
		this.fillWithBlack(gl.TEXTURE_2D);
		this.blackCube = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.blackCube);
		for (let face = 0; face < FACES; face++) this.fillWithBlack(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face);
		this.camera = this.makeCamera();
	}

	private fillWithBlack(target: GLenum): void {
		const { gl } = this;
		gl.texImage2D(target, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, BLACK);
	}

	private makeCamera(): WebGLTexture {
		const { gl } = this;
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, drawCameraPicture());
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		return texture;
	}

	/** The camera's picture instead of the drawn one, from now on. */
	showCamera(video: HTMLVideoElement): void {
		const { gl } = this;
		if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return;
		gl.bindTexture(gl.TEXTURE_2D, this.camera);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
	}

	/** Make the textures of all the pictures that the passes read. */
	async loadPictures({ passes, images }: Job): Promise<void> {
		const inputs = passes.flatMap(pass => pass.inputs).filter(input => input.kind === 'image');
		const initial = passes.flatMap(({ initial }) => initial !== null && images[initial] ? [{ ref: initial, cube: false }] : []);
		const withMipmaps = new Set(inputs.filter(({ mip }) => mip !== 'none').map(keyOf));
		for (const use of [...initial, ...inputs]) {
			const key = keyOf(use);
			const image = images[use.ref];
			if (!image || this.pictures.has(key)) continue;
			this.pictures.set(key, use.cube ? await this.makeCube(use.ref, image, withMipmaps.has(key)) : await this.makeFlat(image, withMipmaps.has(key)));
		}
	}

	/** The texture of a picture; black if there is none. */
	picture(use: Use): WebGLTexture {
		return this.pictures.get(keyOf(use)) ?? (use.cube ? this.blackCube : this.black);
	}

	private async makeFlat(image: Image, hasMipmaps: boolean): Promise<WebGLTexture> {
		const { gl } = this;
		const bitmap = await createImageBitmap(blobOf(image), { ...AS_IT_IS, imageOrientation: 'flipY' });
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
		if (hasMipmaps) gl.generateMipmap(gl.TEXTURE_2D);
		return texture;
	}

	/** A cubemap from its strip: six square faces side by side. */
	private async makeCube(ref: string, image: Image, hasMipmaps: boolean): Promise<WebGLTexture> {
		const { gl } = this;
		const blob = blobOf(image);
		const { width, height: side } = await createImageBitmap(blob, AS_IT_IS);
		if (width !== FACES * side) throw new Error(`${ref}: a cubemap strip must be six times as wide as high`);
		const faces = await Promise.all(Array.from({ length: FACES }, (_, face) => createImageBitmap(blob, face * side, 0, side, side, AS_IT_IS)));
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
		for (const [face, bitmap] of faces.entries()) {
			gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
		}
		if (hasMipmaps) gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
		return texture;
	}
}

/** The numbers of the file, untouched by its colour profile or its alpha. */
const AS_IT_IS: ImageBitmapOptions = { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

const blobOf = ({ b64, mime }: Image): Blob => new Blob([Uint8Array.from(atob(b64), char => char.charCodeAt(0))], { type: mime });
