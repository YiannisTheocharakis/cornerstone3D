import AnnotationDisplayTool from './base/AnnotationDisplayTool';
import { vec3 } from 'gl-matrix';
import {
  getEnabledElementByIds,
  getRenderingEngines,
  utilities as csUtils,
} from '@cornerstonejs/core';
import type { ScaleOverlayAnnotation } from '../types/ToolSpecificAnnotationTypes';
import type { Types } from '@cornerstonejs/core';
import {
  addAnnotation,
  getAnnotations,
} from '../stateManagement/annotation/annotationState';
import {
  drawLine as drawLineSvg,
  drawTextBox as drawTextBoxSvg,
} from '../drawingSvg';
import type { PublicToolProps, ToolProps, SVGDrawingHelper } from '../types';
import type { StyleSpecifier } from '../types/AnnotationStyle';
import { getToolGroup } from '../store/ToolGroupManager';

const viewportsWithAnnotations = [];

/**
 * @public
 * @class ScaleOverlayTool
 * @memberof Tools
 *
 * @classdesc Tool for displaying a scale overlay on the image.
 * @extends Tools.Base.BaseTool
 */
class ScaleOverlayTool extends AnnotationDisplayTool {
  static toolName;

  _throttledCalculateCachedStats: Function;
  editData: {
    renderingEngine: Types.IRenderingEngine;
    viewport: Types.IViewport;
    annotation: ScaleOverlayAnnotation;
  } | null = null;
  isDrawing: boolean;
  isHandleOutsideImage: boolean;

  constructor(
    toolProps: PublicToolProps = {},
    defaultToolProps: ToolProps = {
      configuration: {
        viewportId: '',
        scaleLocation: 'bottom',
      },
    }
  ) {
    super(toolProps, defaultToolProps);
  }

  _init = (): void => {
    const renderingEngines = getRenderingEngines();
    const renderingEngine = renderingEngines[0];

    if (!renderingEngine) {
      return;
    }

    // get viewports with tool enabled
    const viewportIds = getToolGroup(this.toolGroupId).viewportsInfo;

    if (!viewportIds) {
      return;
    }

    // get enabled elements
    const enabledElements = viewportIds.map((e) =>
      getEnabledElementByIds(e.viewportId, e.renderingEngineId)
    );

    let { viewport } = enabledElements[0];
    const { FrameOfReferenceUID } = enabledElements[0];

    // onCameraModified, configuration.viewportId is set to the active
    // viewport Id, here we are setting the viewport variable to the
    // viewport with the matching Id
    if (this.configuration.viewportId) {
      enabledElements.forEach((element) => {
        if (element.viewport.id == this.configuration.viewportId) {
          viewport = element.viewport;
        }
      });
    }

    if (!viewport) {
      return;
    }

    const { viewUp, viewPlaneNormal } = viewport.getCamera();

    const viewportCanvasCornersInWorld =
      csUtils.getViewportImageCornersInWorld(viewport);

    let annotation = this.editData?.annotation;

    const annotations = getAnnotations(this.getToolName(), viewport.element);

    // if annotations have been created, get the annotation for the
    // current viewport Id
    if (annotations.length) {
      annotation = annotations.filter(
        (thisAnnotation) => thisAnnotation.data.viewportId == viewport.id
      )[0] as ScaleOverlayAnnotation;
    }

    // viewportsWithAnnotations stores which viewports have an annotation,
    // if the viewport does not have an annotation, create a new one
    enabledElements.forEach((element) => {
      const { viewport } = element;
      if (!viewportsWithAnnotations.includes(viewport.id)) {
        const newAnnotation: ScaleOverlayAnnotation = {
          metadata: {
            toolName: this.getToolName(),
            viewPlaneNormal: <Types.Point3>[...viewPlaneNormal],
            viewUp: <Types.Point3>[...viewUp],
            FrameOfReferenceUID,
            referencedImageId: null,
          },
          data: {
            handles: {
              points: csUtils.getViewportImageCornersInWorld(viewport),
            },
            viewportId: viewport.id,
          },
        };

        viewportsWithAnnotations.push(viewport.id);

        addAnnotation(newAnnotation, viewport.element);
        annotation = newAnnotation;
      }
    });

    if (
      this.editData?.annotation &&
      this.editData.annotation.data.viewportId == viewport.id
    ) {
      this.editData.annotation.data.handles.points =
        viewportCanvasCornersInWorld;
      this.editData.annotation.data.viewportId = viewport.id;
    }

    this.editData = {
      viewport,
      renderingEngine,
      annotation,
    };
  };

  onSetToolEnabled = (): void => {
    this._init();
  };

  onCameraModified = (evt: Types.EventTypes.CameraModifiedEvent): void => {
    // If the camera is modified, we need to update the viewport
    // that the camera was modified on
    this.configuration.viewportId = evt.detail.viewportId;
    this._init();
  };

  /**
   * Used to draw the scale annotation in each request animation
   * frame.
   *
   * @param enabledElement - The Cornerstone's enabledElement.
   * @param svgDrawingHelper - The svgDrawingHelper providing the context for drawing.
   * @returns
   */
  renderAnnotation(
    enabledElement: Types.IEnabledElement,
    svgDrawingHelper: SVGDrawingHelper
  ) {
    if (!this.editData || !this.editData.viewport) {
      return;
    }

    const location = this.configuration.scaleLocation;
    // factors is used to calculate the canvas coordinates for the scale
    // and the text
    // p1 and p2 are the start and end points of the scale
    // text is the position of the text
    // tickHeight is the height of the ticks
    // tickHorz and tickVert are the horizontal and vertical ticks
    // tickHorz and tickVert are the horizontal and vertical ticks
    // 0.1 means 10% from the left or right or top or bottom etc
    const factors = {
      bottom: {
        p1: [0.1, 0.9],
        p2: [0.9, 0.9],
        text: [0.4, 0.85],
        tickHeight: 10,
        tickHorz: 1,
        tickVert: 0,
      },
      top: {
        p1: [0.1, 0.1],
        p2: [0.9, 0.1],
        text: [0.4, 0.005],
        tickHeight: -10,
        tickHorz: 1,
        tickVert: 0,
      },
      left: {
        p1: [0.1, 0.1],
        p2: [0.1, 0.9],
        text: [0.005, 0.9],
        tickHeight: -10,
        tickHorz: 0,
        tickVert: 1,
      },
      right: {
        p1: [0.9, 0.1],
        p2: [0.9, 0.9],
        text: [0.8, 0.9],
        tickHeight: 10,
        tickHorz: 0,
        tickVert: 1,
      },
    };

    const { viewport } = enabledElement;

    const annotations = getAnnotations(this.getToolName(), viewport.element);
    const annotation = annotations.filter(
      (thisAnnotation) => thisAnnotation.data.viewportId == viewport.id
    )[0];
    const canvas = enabledElement.viewport.canvas;

    const renderStatus = false;

    if (!viewport) {
      return renderStatus;
    }

    const styleSpecifier: StyleSpecifier = {
      toolGroupId: this.toolGroupId,
      toolName: this.getToolName(),
      viewportId: enabledElement.viewport.id,
    };

    // const topLeft = annotation.data.handles.points[0];
    // const topRight = annotation.data.handles.points[1];
    const bottomLeft = annotation.data.handles.points[2];
    const bottomRight = annotation.data.handles.points[3];

    const worldWidthViewport = vec3.distance(bottomLeft, bottomRight);
    // const worldHeightViewport = vec3.distance(topLeft, bottomLeft);

    const { annotationUID } = annotation;

    // Get the actual display dimensions accounting for device pixel ratio and browser zoom
    const canvasRect = canvas.getBoundingClientRect();
    const displayWidth = canvasRect.width;
    const displayHeight = canvasRect.height;

    const scaleCanvasCoordinates = [
      [
        displayWidth * factors[location].p1[0],
        displayHeight * factors[location].p1[1],
      ],
      [
        displayWidth * factors[location].p2[0],
        displayHeight * factors[location].p2[1],
      ],
    ];

    styleSpecifier.annotationUID = annotationUID;
    const lineWidth = this.getStyle('lineWidth', styleSpecifier, annotation);
    const lineDash = this.getStyle('lineDash', styleSpecifier, annotation);
    const color = this.getStyle('color', styleSpecifier, annotation);
    const shadow = this.getStyle('shadow', styleSpecifier, annotation);

    const scaleId = `${annotationUID}-scaleline`;
    const scaleLineUID = '1';

    drawLineSvg(
      svgDrawingHelper,
      annotationUID,
      scaleLineUID,
      scaleCanvasCoordinates[0] as Types.Point2,
      scaleCanvasCoordinates[1] as Types.Point2,
      {
        color,
        width: lineWidth,
        lineDash,
        shadow,
      },
      scaleId
    );

    // draws inner ticks for scale
    const numberOfTicks = 20;
    let tickSize =
      (scaleCanvasCoordinates[1][0] - scaleCanvasCoordinates[0][0]) /
      numberOfTicks;
    tickSize =
      location === 'bottom' || location === 'top'
        ? tickSize
        : (scaleCanvasCoordinates[1][1] - scaleCanvasCoordinates[0][1]) /
          numberOfTicks;

    for (let i = 0; i <= numberOfTicks; i++) {
      const tickID = `${annotationUID}_tick${i}`;

      drawLineSvg(
        svgDrawingHelper,
        annotationUID,
        tickID,
        [
          scaleCanvasCoordinates[0][0] +
            tickSize * i * factors[location].tickHorz,
          scaleCanvasCoordinates[0][1] +
            tickSize * i * factors[location].tickVert,
        ] as Types.Point2,
        [
          scaleCanvasCoordinates[0][0] +
            tickSize * i * factors[location].tickHorz -
            factors[location].tickHeight * factors[location].tickVert,
          scaleCanvasCoordinates[0][1] +
            tickSize * i * factors[location].tickVert -
            factors[location].tickHeight * factors[location].tickHorz,
        ] as Types.Point2,
        {
          color,
          width: lineWidth,
          lineDash,
          shadow,
        },
        tickID
      );
    }

    const textBoxLines = [];
    const textCanvasCoordinates = [
      displayWidth * factors[location].text[0],
      displayHeight * factors[location].text[1],
    ];

    const scaleSizeDisplayValue = parseFloat(
      (worldWidthViewport * 0.8).toFixed(2)
    );

    textBoxLines[0] =
      scaleSizeDisplayValue >= 50
        ? `${parseFloat((scaleSizeDisplayValue / 10).toFixed(2))} cm`
        : `${parseFloat(scaleSizeDisplayValue.toFixed(2))} mm`;

    const textUID = 'text0';
    drawTextBoxSvg(
      svgDrawingHelper,
      annotationUID,
      textUID,
      textBoxLines,
      [textCanvasCoordinates[0], textCanvasCoordinates[1]],
      {
        fontFamily: 'Helvetica Neue, Helvetica, Arial, sans-serif',
        fontSize: '14px',
        lineDash: '2,3',
        lineWidth: '1',
        shadow: true,
        color: color,
      }
    );

    /////////Round to the nearest 50mm
    if (location === 'bottom' && scaleSizeDisplayValue > 50) {
      const scaleSizeRounded = Math.floor(scaleSizeDisplayValue / 50) * 50;
      const scaleRatio = scaleSizeRounded / scaleSizeDisplayValue;

      // Calculate the scale length in canvas coordinates
      const originalScaleLength =
        scaleCanvasCoordinates[1][0] - scaleCanvasCoordinates[0][0];
      const newScaleLength = originalScaleLength * scaleRatio;

      // Center the scale horizontally
      const centerX = displayWidth / 2;
      const startX = centerX - newScaleLength / 2;
      const endX = centerX + newScaleLength / 2;

      const newScaleCanvasCoordinates = [
        [startX, displayHeight * 0.8],
        [endX, displayHeight * 0.8],
      ];

      const scaleId2 = `${annotationUID}-scaleline2`;
      const scaleLineUID2 = '2';

      drawLineSvg(
        svgDrawingHelper,
        annotationUID,
        scaleLineUID2,
        newScaleCanvasCoordinates[0] as Types.Point2,
        newScaleCanvasCoordinates[1] as Types.Point2,
        {
          color,
          width: 5,
          lineDash: '2,10',
          shadow,
        },
        scaleId2
      );

      const scaleId3 = `${annotationUID}-scaleline3`;
      const scaleLineUID3 = '3';
      drawLineSvg(
        svgDrawingHelper,
        annotationUID,
        scaleLineUID3,
        newScaleCanvasCoordinates[0] as Types.Point2,
        newScaleCanvasCoordinates[1] as Types.Point2,
        {
          color,
          width: 1,
          lineDash,
          shadow,
        },
        scaleId3
      );

      const textBoxLines1 = [];
      textBoxLines1[0] =
        scaleSizeDisplayValue >= 50
          ? `${parseFloat((scaleSizeRounded / 10).toFixed(2))} cm`
          : `${parseFloat(scaleSizeRounded.toFixed(2))} mm`;

      // Center the text above the scale
      const textCanvasCoordinates1 = [
        displayWidth * factors[location].text[0],
        displayHeight * 0.75,
      ];

      const textUID1 = 'text1';
      drawTextBoxSvg(
        svgDrawingHelper,
        annotationUID,
        textUID1,
        textBoxLines1,
        [textCanvasCoordinates1[0], textCanvasCoordinates1[1]],
        {
          fontFamily: 'Helvetica Neue, Helvetica, Arial, sans-serif',
          fontSize: '14px',
          lineDash: '2,3',
          lineWidth: '1',
          shadow: true,
          color: color,
        }
      );
    }

    return renderStatus;
  }
}

ScaleOverlayTool.toolName = 'ScaleOverlay';
export default ScaleOverlayTool;
