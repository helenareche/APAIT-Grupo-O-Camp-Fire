# APAIT – Grupo O
## Análisis de áreas quemadas: Camp Fire (California, 2018)

**Asignatura:** Algoritmos de procesado y análisis de imagen. Aplicación a teledetección  
**Curso:** 2026–2027  
**Grupo:** O

---

## 1. Objetivo del proyecto

El objetivo de este proyecto es analizar el incendio forestal Camp Fire, ocurrido en California (Estados Unidos) en noviembre de 2018.

Se pretende estimar la superficie afectada por el incendio, estudiar la severidad de las zonas quemadas y diferenciar la superficie correspondiente a cobertura forestal de la correspondiente a zonas urbanas, especialmente en el entorno de Paradise.

## 2. Área de estudio

- **Incendio:** Camp Fire.
- **Localización:** California, Estados Unidos.
- **Fecha del incendio:** noviembre de 2018.
- **Zona de interés:** área afectada por el incendio y entorno de Paradise.

## 3. Datos utilizados

Se utilizarán imágenes de satélite Landsat 8 o Sentinel-2, junto con productos de referencia para comparar los resultados.

- Imágenes anteriores al incendio: octubre de 2018.
- Imágenes posteriores al incendio: diciembre de 2018 o enero de 2019.
- Producto MTBS para la comparación de severidad y superficie quemada.
- Producto MCD64A1 para la validación complementaria.
- Información de cobertura del suelo para diferenciar las superficies afectadas.

## 4. Metodología

El análisis se realizará mediante Google Earth Engine e incluirá:

1. Selección y preprocesamiento de imágenes satelitales.
2. Cálculo de índices espectrales y diferencias antes y después del incendio.
3. Delimitación de la superficie quemada.
4. Clasificación de la severidad del incendio.
5. Cálculo de superficies por severidad y cobertura del suelo.
6. Validación y comparación con productos de referencia.

## 5. Estructura del repositorio

- `scripts/`: códigos de Google Earth Engine.
- `datos/`: información auxiliar y fuentes de datos.
- `resultados/`: mapas, tablas y archivos exportados.

## 6. Herramientas

- Google Earth Engine.
- JavaScript.
- GitHub.

## 7. Resultados

En esta sección se incorporarán los mapas, las estimaciones de superficie quemada, el desglose por severidad y cobertura, y los resultados de validación una vez completado el análisis.

## 8. Referencias

- MTBS (Monitoring Trends in Burn Severity).
- MODIS MCD64A1.
- Sentinel-2 / Landsat 8.
- Material docente de la asignatura APAIT.
