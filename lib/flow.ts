// Sentido de la corriente. Cada flecha es [x, y, ángulo] sobre el trazo del río en paraguay.svg, con el ángulo en
// grados desde la derecha y en sentido horario. Si cambia el dibujo del mapa, hay que volver a calcularlas.
export const flow:Record<string,[number,number,number][]>={
 'Río Paraguay':[[105,-414.8,100],[49.6,-277,65],[53.8,-64.9,60],[107.1,35.2,96],[22,309.9,85]],
 'Río Paraná':[[374.6,130,109],[345.3,290,108],[64.3,387.1,-162],[-33.6,429.8,88]],
 'Río Pilcomayo':[[-444.9,-209.6,33],[-224.5,38.7,20],[-68.9,110.9,27]]
}
export const course:Record<string,string>={
 'Río Paraguay':'Corre hacia el sur y desemboca en el río Paraná',
 'Río Paraná':'Corre hacia el sur y el oeste, y sigue por Argentina',
 'Río Pilcomayo':'Corre hacia el sureste, en dirección al río Paraguay',
 'Río Tebicuary':'Corre hacia el oeste y desemboca en el río Paraguay'
}
