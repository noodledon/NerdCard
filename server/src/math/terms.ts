import { countTerms, listSignedTerms } from './counters.js';
import { parseExpression, serialize } from './expressions.js';

/**
 * §7.1 term-specific differentiation: replace one top-level sum/difference
 * term with its derivative and rejoin the untouched siblings in order.
 *
 * A single-term expression (including `-(x + y)`) uses the whole original
 * string so term 0 matches a whole-function derivative.
 */
export function rewriteTermDerivative(
  expression: string,
  variable: string,
  termIndex: number,
  derivative: (expr: string, variable: string) => string,
): string {
  const terms = listSignedTerms(parseExpression(expression));
  if (!Number.isInteger(termIndex) || termIndex < 0 || termIndex >= terms.length) {
    throw new Error('invalid term selector');
  }
  if (terms.length === 1) {
    return derivative(expression, variable);
  }
  const rewritten = terms.map((term, index) => {
    const source = serialize(term.node);
    return {
      sign: term.sign,
      expression: index === termIndex ? derivative(source, variable) : source,
    };
  });
  return rewritten
    .map((term, index) => {
      const body = countTerms(parseExpression(term.expression)) > 1
        ? `(${term.expression})`
        : term.expression;
      if (index === 0) return term.sign === '-' ? `-${body}` : body;
      return `${term.sign} ${body}`;
    })
    .join(' ');
}
