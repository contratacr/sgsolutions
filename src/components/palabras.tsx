/** Título que entra palabra por palabra (solo CSS: transform y opacity). El texto completo sigue siendo el mismo para lectores y buscadores. */
export function Palabras({texto}:{texto:string}){
 const palabras=texto.split(' ');
 return <>{palabras.map((p,i)=><span key={i}><span className="palabra" style={{'--i':i} as React.CSSProperties}>{p}</span>{i<palabras.length-1?' ':''}</span>)}</>;
}
