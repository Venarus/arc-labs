/** Sözdizimi ağacı. `type`, `constant` ve `target` alanlarını derleyici doldurur. */

import type { SourcePosition } from './lexer.ts';
import type { StructDef, Type } from './types.ts';

interface Node {
  readonly at: SourcePosition;
}

interface ExprBase extends Node {
  /** Çözümlenen değer türü. */
  type?: Type;
  /** Seçilen işlev (çağrı ve kullanıcı tanımlı işleçler). */
  target?: FunctionDecl | null;
}

export interface ListItem {
  readonly field: string | null;
  readonly value: Expr;
}

export type Expr =
  | (ExprBase & { readonly kind: 'num'; readonly value: number; type: Type })
  | (ExprBase & { readonly kind: 'str'; readonly value: string })
  | (ExprBase & { readonly kind: 'name'; readonly name: string; readonly scope: string | null })
  | (ExprBase & { readonly kind: 'this' })
  | (ExprBase & { readonly kind: 'unary'; readonly op: string; readonly arg: Expr })
  | (ExprBase & { readonly kind: 'inc'; readonly op: '++' | '--'; readonly prefix: boolean; readonly arg: Expr })
  | (ExprBase & { readonly kind: 'bin'; readonly op: string; readonly left: Expr; readonly right: Expr })
  | (ExprBase & { readonly kind: 'assign'; readonly op: string; readonly left: Expr; readonly right: Expr })
  | (ExprBase & { readonly kind: 'cond'; readonly test: Expr; readonly yes: Expr; readonly no: Expr })
  | (ExprBase & { readonly kind: 'call'; readonly callee: Expr; readonly args: Expr[] })
  | (ExprBase & { readonly kind: 'index'; readonly object: Expr; readonly index: Expr })
  | (ExprBase & { readonly kind: 'member'; readonly object: Expr; readonly name: string; readonly arrow: boolean })
  | (ExprBase & { readonly kind: 'cast'; readonly to: Type; readonly arg: Expr })
  | (ExprBase & { readonly kind: 'construct'; readonly to: Type; readonly args: Expr[] })
  | (ExprBase & { readonly kind: 'sizeof'; readonly of: Type | null; readonly arg: Expr | null })
  | (ExprBase & { readonly kind: 'new'; readonly to: Type; readonly count: Expr | null; readonly args: Expr[] })
  | (ExprBase & { readonly kind: 'delete'; readonly arg: Expr })
  | (ExprBase & { readonly kind: 'list'; readonly items: ListItem[] })
  | (ExprBase & { readonly kind: 'lambda'; readonly fn: FunctionDecl })
  | (ExprBase & { readonly kind: 'comma'; readonly left: Expr; readonly right: Expr });

export interface VariableDecl extends Node {
  readonly name: string;
  type: Type;
  /** `= ifade`, `= {…}` ya da null. */
  readonly init: Expr | null;
  /** `T ad(…)` biçimindeki kurucu değerleri. */
  readonly args: Expr[] | null;
  readonly isStatic: boolean;
  readonly isConst: boolean;
  readonly isExtern: boolean;
  /** Sınıfın durağan üyesiyse sahibi. */
  readonly owner: StructDef | null;
}

export interface Parameter {
  readonly name: string;
  readonly type: Type;
  readonly init: Expr | null;
}

export interface FunctionDecl extends Node {
  readonly name: string;
  owner: StructDef | null;
  readonly ret: Type;
  readonly params: Parameter[];
  readonly variadic: boolean;
  body: Stmt | null;
  /** Kurucunun ilk değer listesi. */
  inits: { name: string; args: Expr[]; at: SourcePosition }[];
  isStatic: boolean;
  isVirtual: boolean;
  readonly role: 'plain' | 'constructor' | 'destructor';
  /** Derleyicinin verdiği numara; -1: henüz çağrılmadı. */
  index: number;
}

export type Stmt = Node &
  (
    | { readonly kind: 'block'; readonly body: Stmt[] }
    | { readonly kind: 'expr'; readonly value: Expr }
    | { readonly kind: 'decl'; readonly variables: VariableDecl[] }
    | { readonly kind: 'if'; readonly test: Expr; readonly yes: Stmt; readonly no: Stmt | null }
    | { readonly kind: 'while'; readonly test: Expr; readonly body: Stmt }
    | { readonly kind: 'do'; readonly test: Expr; readonly body: Stmt }
    | { readonly kind: 'for'; readonly init: Stmt | null; readonly test: Expr | null; readonly step: Expr | null; readonly body: Stmt }
    | { readonly kind: 'each'; readonly variable: VariableDecl; readonly range: Expr; readonly body: Stmt }
    | { readonly kind: 'switch'; readonly value: Expr; readonly body: Stmt[] }
    | { readonly kind: 'case'; readonly value: Expr | null; readonly last: Expr | null }
    | { readonly kind: 'break' }
    | { readonly kind: 'continue' }
    | { readonly kind: 'return'; readonly value: Expr | null }
    | { readonly kind: 'empty' }
  );

/** Adlandırılmış sabit (enum üyesi): değeri `value` ya da bir önceki üyenin bir fazlası. */
export interface EnumConstant extends Node {
  readonly type: Type;
  readonly value: Expr | null;
  readonly previous: EnumConstant | null;
  known?: number;
}

export interface Program {
  readonly functions: Map<string, FunctionDecl[]>;
  readonly globals: VariableDecl[];
  readonly structs: Map<string, StructDef>;
  readonly constants: Map<string, EnumConstant>;
}
