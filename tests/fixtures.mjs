// Solo se importa al ejecutar las pruebas. Ninguna consulta sale a la red.
globalThis.fetch = async url => {
  if(process.env.SIMULATE_FAILURE==='yes')throw Error('Corte simulado')
  const path=new URL(url).pathname
  if(path.endsWith('/avisos/'))return new Response('<article>No hay aviso meteorológico vigente</article>')
  if(path.endsWith('indexconvencional.php'))return new Response(
    '<h3>Río Paraguay</h3><table><tr><td><a href="vermas_convencional.php?code=2000086218">Asunción</a></td>'+
    '<td>01/01/2020</td><td>1,25 m</td><td>+3 cm</td></tr></table>')
  if(path.endsWith('vermas.php'))return new Response(
    'var php_vars = {"nombre":"Asunción","categories":["2020-01-01"],"data":[1.25]};')
  if(path.endsWith('/alertas-hidrologicas'))return new Response(
    '<table><tr><td>Asunción</td><td>01/01/2020</td><td>1,25 mts</td><td>Normal</td></tr></table>')
  return new Response('Formato desconocido')
}
