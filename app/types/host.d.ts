// Native modules registered by the C++ host (src/mod_*.cpp, src/main.cpp).
declare module "mpv" {
  export function create(opts?: Record<string, any>): any;
  export function command(args: any): any;
  export function setProperty(name: string, value: any): any;
  export function getProperty(name: string): any;
  export function observe(name: string): any;
  export function onEvent(cb: (ev: any) => void): void;
  export function destroy(): void;
}
declare module "http" {
  export interface HttpResponse { status: number; headers: Record<string, string>; body: any }
  export function request(opts: {
    method?: string; url: string; headers?: Record<string, string>; body?: any;
    timeout?: number; as?: "text" | "arraybuffer"; followRedirects?: boolean;
  }): Promise<HttpResponse> & { cancel(): void };
}
declare module "sys" {
  export function readdir(path: string): any;
  export function writeFile(path: string, data: any): any;
  export function mkdir(path: string): any;
  export function exists(path: string): boolean;
  export function cpuMs(): number;
  export function tmpdir(): string;
  export function exeDir(): string;
  export function rename(from: string, to: string): any;
  export function readBytes(path: string, ...rest: any[]): any;
  export function remove(path: string): any;
  export function getenv(name: string): string | undefined;
  export function readFile(path: string): any;
  export function isDir(path: string): boolean;
}
declare module "tags" {
  export function read(path: string, ...rest: any[]): any;
  export function decodeText(buf: any): string;
}
declare module "media" {
  export function init(): any;
  export function setMetadata(m: any): void;
  export function setState(s: any): void;
  export function seeked(pos: number): void;
  export function onCommand(cb: (cmd: any) => void): void;
}
