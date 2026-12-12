
/************************************************************
 * APAIT - GRUPO O
 * CAMP FIRE (CALIFORNIA, 2018)
 * ARCHIVO: 04_clasificacion_severidad.js
 *
 * PASO 4. CLASIFICACIÓN DE LA SEVERIDAD
 ************************************************************/

// 1. CARGAR EL PERÍMETRO OFICIAL Y DEFINIR EL AOI

var mtbs = ee.FeatureCollection(
  'USFS/GTAC/MTBS/burned_area_boundaries/v1'
);

var paradise = ee.Geometry.Point([-121.6219, 39.7596]);

var campFire = mtbs
  .filter(ee.Filter.eq('Incid_Name', 'CAMP'))
  .filterBounds(paradise.buffer(50000));

var registroCamp = ee.Feature(campFire.first());

var perimetroCamp = registroCamp.geometry();

var aoi = perimetroCamp.buffer(10000);


// 2. CARGAR SENTINEL-2 Y SELECCIONAR LAS IMÁGENES

var S2 = ee.ImageCollection('COPERNICUS/S2_HARMONIZED');

var coleccionPRE = S2
  .filterBounds(aoi)
  .filterDate('2018-10-07', '2018-10-08');

var coleccionPOST = S2
  .filterBounds(aoi)
  .filterDate('2018-12-31', '2019-01-01');


// 3. APLICAR LA MÁSCARA QA60

function mascaraQA60(imagen) {

  var qa = imagen.select('QA60');

  var nubes = qa.bitwiseAnd(1 << 10).eq(0);

  var cirros = qa.bitwiseAnd(1 << 11).eq(0);

  var mascara = nubes.and(cirros);

  return imagen.updateMask(mascara);
}

coleccionPRE = coleccionPRE.map(mascaraQA60);

coleccionPOST = coleccionPOST.map(mascaraQA60);


// 4. CREAR LOS MOSAICOS Y CALCULAR EL dNBR

var proyeccionAnalisis = ee.Image(coleccionPRE.first())
  .select('B12')
  .projection();

var imagenPRE = coleccionPRE
  .mosaic()
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);

var imagenPOST = coleccionPOST
  .mosaic()
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);

var NBR_PRE = imagenPRE
  .normalizedDifference(['B8', 'B12'])
  .rename('NBR_PRE');

var NBR_POST = imagenPOST
  .normalizedDifference(['B8', 'B12'])
  .rename('NBR_POST');

var dNBR = NBR_PRE
  .subtract(NBR_POST)
  .rename('dNBR');


// 5. CLASIFICAR LA SEVERIDAD

// 0 = No quemado
// 1 = Severidad baja
// 2 = Severidad moderada-baja
// 3 = Severidad moderada-alta
// 4 = Severidad alta

var severidad = dNBR.multiply(0)
  .where(dNBR.gte(0.10), 1)
  .where(dNBR.gte(0.27), 2)
  .where(dNBR.gte(0.44), 3)
  .where(dNBR.gte(0.66), 4)
  .rename('severidad')
  .toByte()
  .clip(aoi);


// 6. DEFINIR LOS COLORES DE LAS CINCO CLASES

var PALETA_SEV = [
  'ffffff',  // 0: No quemado
  'fee08b',  // 1: Baja
  'fdae61',  // 2: Moderada-baja
  'f46d43',  // 3: Moderada-alta
  'a50026'   // 4: Alta
];


// 7. MOSTRAR LA CLASIFICACIÓN EN EL MAPA

Map.centerObject(perimetroCamp, 10);

Map.addLayer(
  severidad,
  {
    min: 0,
    max: 4,
    palette: PALETA_SEV
  },
  'Severidad del incendio - Camp Fire'
);

Map.addLayer(
  perimetroCamp,
  {color: 'blue'},
  'Perímetro oficial MTBS'
);


// 8. CALCULAR LAS HECTÁREAS DE CADA CLASE

function calcularSuperficiePorClase(geometria) {

  // Calcular el área de cada píxel en hectáreas.
  var areaHa = ee.Image.pixelArea()
    .divide(10000)
    .rename('hectareas');

  // Añadir la banda de clasificación.
  var imagenAreas = areaHa.addBands(severidad);

  // Excluir la clase 0: no quemado.
  imagenAreas = imagenAreas.updateMask(severidad.gt(0));

  // Sumar las hectáreas agrupándolas por clase.
  var resultado = imagenAreas.reduceRegion({
    reducer: ee.Reducer.sum().group({
      groupField: 1,
      groupName: 'clase'
    }),
    geometry: geometria,
    crs: proyeccionAnalisis,
    scale: 20,
    maxPixels: 1e10
  });

  // Recuperar los grupos de resultados.
  var grupos = ee.List(resultado.get('groups'));

  // Nombres de las clases.
  var nombres = ee.List([
    '',
    'Baja',
    'Moderada-baja',
    'Moderada-alta',
    'Alta'
  ]);

  // Crear una tabla con las hectáreas de cada clase.
  var tabla = ee.FeatureCollection(
    grupos.map(function(grupo) {

      grupo = ee.Dictionary(grupo);

      var clase = ee.Number(grupo.get('clase'));

      return ee.Feature(null, {
        clase: nombres.get(clase),
        codigo: clase,
        hectareas: grupo.get('sum')
      });

    })
  );

  return tabla;
}


// 9. CALCULAR LAS SUPERFICIES EN TODO EL AOI

var superficiesAOI = calcularSuperficiePorClase(aoi);

print(
  'Hectáreas por clase de severidad en el AOI:',
  superficiesAOI
);


// 10. CALCULAR LAS SUPERFICIES DENTRO DEL PERÍMETRO MTBS

var superficiesPerimetro = calcularSuperficiePorClase(
  perimetroCamp
);

print(
  'Hectáreas por clase dentro del perímetro MTBS:',
  superficiesPerimetro
);


// 11. MOSTRAR EL GRÁFICO DE SUPERFICIES

var graficoSeveridad = ui.Chart.feature.byFeature({
  features: superficiesAOI,
  xProperty: 'clase',
  yProperties: ['hectareas']
})
.setChartType('ColumnChart')
.setOptions({
  title: 'Superficie por clase de severidad - Camp Fire',
  hAxis: {
    title: 'Clase de severidad'
  },
  vAxis: {
    title: 'Superficie (hectáreas)'
  },
  legend: {
    position: 'none'
  }
});

print('Gráfico de severidad:', graficoSeveridad);


// 12. CREAR LA LEYENDA DEL MAPA

var leyenda = ui.Panel({
  style: {
    position: 'bottom-left',
    padding: '8px 15px'
  }
});

var tituloLeyenda = ui.Label({
  value: 'Severidad del incendio',
  style: {
    fontWeight: 'bold',
    fontSize: '14px',
    margin: '0 0 8px 0'
  }
});

leyenda.add(tituloLeyenda);


// Nombres y colores de las cinco clases.
var nombresClases = [
  'Sin quemar',
  'Baja',
  'Moderada-baja',
  'Moderada-alta',
  'Alta'
];

var coloresClases = PALETA_SEV;


// Crear una fila de leyenda para cada clase.
for (var i = 0; i < nombresClases.length; i++) {

  var fila = ui.Panel({
    widgets: [

      ui.Label({
        style: {
          backgroundColor: '#' + coloresClases[i],
          padding: '8px',
          margin: '0 8px 4px 0'
        }
      }),

      ui.Label({
        value: nombresClases[i],
        style: {
          margin: '0 0 4px 0'
        }
      })

    ],
    layout: ui.Panel.Layout.Flow('horizontal')
  });

  leyenda.add(fila);
}

// Añadir la leyenda al mapa.
Map.add(leyenda);
