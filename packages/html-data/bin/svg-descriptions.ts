export const svgNotice = `/*!
Copyright © 2023 W3C®. This software or document includes material copied from or derived from Scalable Vector Graphics (SVG) 1.1 (Second Edition), https://www.w3.org/TR/SVG11/single-page.html.
W3C Recommendation, 16 August 2011.
Copyright © 2011 W3C® (MIT, ERCIM, Keio), All Rights Reserved. W3C liability, trademark and document use rules apply.
https://www.w3.org/copyright/document-license-2023/
*/`;

// SVG 1.1 uses different definitions for the same attribute on different elements.
export const svgDescriptions: Record<string, string | undefined> = {
  "#animate-AccumulateAttribute":
    "Add each repeat’s change to the result of the previous repeat.",
  "#animate-AdditiveAttribute":
    "Choose whether the animation replaces the existing value or adds to it.",
  "#animate-AnimateTransformElementTypeAttribute":
    "Choose which transform to animate, such as a rotation or a translation.",
  "#animate-AttributeNameAttribute":
    "Name the attribute or CSS property to animate.",
  "#animate-AttributeTypeAttribute":
    "Choose whether the animation targets a CSS property or an XML attribute, or let SVG choose.",
  "#animate-BeginAttribute": "Set the time or event that starts the animation.",
  "#animate-ByAttribute":
    "Set how much the value changes during the animation.",
  "#animate-CalcModeAttribute":
    "Choose how the animation moves between values.",
  "#animate-DurAttribute": "Set how long one cycle lasts.",
  "#animate-EndAttribute": "Set the time or event that ends the animation.",
  "#animate-FillAttribute":
    "Choose whether the animation keeps its final effect or removes it when it ends.",
  "#animate-FromAttribute": "Set the starting value.",
  "#animate-HrefAttribute":
    "Reference the element to animate in this SVG document.",
  "#animate-KeyPointsAttribute":
    "Set positions along the motion path for the times in keyTimes.",
  "#animate-KeySplinesAttribute":
    "Define the easing curve for each interval between keyframes.",
  "#animate-KeyTimesAttribute":
    "Set when each value is reached, from 0 at the start to 1 at the end.",
  "#animate-MPathElementHrefAttribute":
    "Reference the path the animated element follows.",
  "#animate-MaxAttribute": "Limit how long the animation can stay active.",
  "#animate-MinAttribute": "Set the shortest time the animation stays active.",
  "#animate-OriginAttribute": "SVG 1.1 ignores this motion setting.",
  "#animate-PathAttribute": "Enter the path the animated element follows.",
  "#animate-RepeatCountAttribute":
    "Choose how many times the animation repeats.",
  "#animate-RepeatDurAttribute": "Set the total time available for repeats.",
  "#animate-RestartAttribute": "Choose when the animation can start again.",
  "#animate-RotateAttribute":
    "Set the angle of the moving element or turn it to follow the path.",
  "#animate-SetElementToAttribute":
    "Set the value to apply while the animation is active.",
  "#animate-ToAttribute": "Set the ending value.",
  "#animate-ValuesAttribute":
    "List the values to animate through, separated by semicolons.",
  "#color-ColorProfileProperty":
    "Identify the color profile to use for a linked raster image.",
  "#color-ColorProperty":
    "Set the color used wherever the SVG refers to currentColor.",
  "#coords-PreserveAspectRatioAttribute":
    "Choose how to scale and align content inside its viewport when the proportions differ.",
  "#coords-TransformAttribute": "Move, scale, rotate or skew the element.",
  "#coords-ViewBoxAttribute":
    "Set the area to fit into the viewport. Enter the minimum x and y coordinates, then the width and height.",
  "#extend-ForeignObjectElementHeightAttribute":
    "Set the height available for the embedded content.",
  "#extend-ForeignObjectElementWidthAttribute":
    "Set the width available for the embedded content.",
  "#extend-ForeignObjectElementXAttribute":
    "Position the left edge of the embedded content.",
  "#extend-ForeignObjectElementYAttribute":
    "Position the top edge of the embedded content.",
  "#filters-EnableBackgroundProperty":
    "Specify how a container makes background pixels available to filters.",
  "#filters-FilterElementFilterResAttribute":
    "Specify the pixel resolution for the filter’s intermediate images.",
  "#filters-FilterElementFilterUnitsAttribute":
    "Choose whether the filter region uses the element’s bounding box or the current coordinate system.",
  "#filters-FilterElementHeightAttribute":
    "Set the height of the area the filter can draw in.",
  "#filters-FilterElementHrefAttribute":
    "Reference another filter in this SVG to supply missing settings and filter steps.",
  "#filters-FilterElementPrimitiveUnitsAttribute":
    "Choose the coordinate system for measurements inside filter steps.",
  "#filters-FilterElementWidthAttribute":
    "Set the width of the area the filter can draw in.",
  "#filters-FilterElementXAttribute":
    "Position the left edge of the filter region.",
  "#filters-FilterElementYAttribute":
    "Position the top edge of the filter region.",
  "#filters-FilterPrimitiveHeightAttribute":
    "Set the height of this filter step’s output region.",
  "#filters-FilterPrimitiveInAttribute":
    "Choose the image or earlier result this filter step uses.",
  "#filters-FilterPrimitiveResultAttribute":
    "Name this result so later filter steps can use it.",
  "#filters-FilterPrimitiveWidthAttribute":
    "Set the width of this filter step’s output region.",
  "#filters-FilterPrimitiveXAttribute":
    "Position the left edge of this filter step’s output region.",
  "#filters-FilterPrimitiveYAttribute":
    "Position the top edge of this filter step’s output region.",
  "#filters-FilterProperty": "Choose a filter to apply to the element.",
  "#filters-FloodColorProperty": "Set the color that fills the filter region.",
  "#filters-FloodOpacityProperty": "Set how opaque the flood color is.",
  "#filters-LightingColorProperty":
    "Set the light color used to shade the surface.",
  "#filters-feBlendIn2Attribute": "Choose the second image to blend.",
  "#filters-feBlendModeAttribute": "Choose how to blend the two images.",
  "#filters-feColorMatrixTypeAttribute":
    "Choose how to transform the image’s color channels.",
  "#filters-feColorMatrixValuesAttribute":
    "Enter the numbers required by the selected color transformation.",
  "#filters-feComponentTransferAmplitudeAttribute":
    "Set the multiplier for the gamma curve.",
  "#filters-feComponentTransferExponentAttribute":
    "Set the power used in the gamma curve.",
  "#filters-feComponentTransferInterceptAttribute":
    "Set the output when the input is zero for a linear adjustment.",
  "#filters-feComponentTransferOffsetAttribute":
    "Set the amount added after the gamma adjustment.",
  "#filters-feComponentTransferSlopeAttribute":
    "Set how quickly the output changes in a linear adjustment.",
  "#filters-feComponentTransferTableValuesAttribute":
    "List the output values for a stepped or interpolated adjustment.",
  "#filters-feComponentTransferTypeAttribute":
    "Choose how to adjust this channel’s values.",
  "#filters-feCompositeIn2Attribute":
    "Choose the second image to combine with the first.",
  "#filters-feCompositeK1Attribute":
    "Set the weight of the product of both inputs in arithmetic mode.",
  "#filters-feCompositeK2Attribute":
    "Set the weight of the first input in arithmetic mode.",
  "#filters-feCompositeK3Attribute":
    "Set the weight of the second input in arithmetic mode.",
  "#filters-feCompositeK4Attribute":
    "Set the constant added to the result in arithmetic mode.",
  "#filters-feCompositeOperatorAttribute":
    "Choose how to combine the two images.",
  "#filters-feConvolveMatrixElementBiasAttribute":
    "Add a constant to the result after dividing.",
  "#filters-feConvolveMatrixElementDivisorAttribute":
    "Set the number used to divide the weighted sum of nearby pixels.",
  "#filters-feConvolveMatrixElementEdgeModeAttribute":
    "Choose how to sample pixels beyond the edges of the image.",
  "#filters-feConvolveMatrixElementKernelMatrixAttribute":
    "Enter the grid of weights used to combine nearby pixels.",
  "#filters-feConvolveMatrixElementKernelUnitLengthAttribute":
    "Set the distance between columns and rows of the filter’s sampling grid.",
  "#filters-feConvolveMatrixElementOrderAttribute":
    "Set the number of columns and rows in the grid of weights.",
  "#filters-feConvolveMatrixElementPreserveAlphaAttribute":
    "Keep the original transparency when applying the filter.",
  "#filters-feConvolveMatrixElementTargetXAttribute":
    "Choose the column aligned with the pixel being processed, starting at 0.",
  "#filters-feConvolveMatrixElementTargetYAttribute":
    "Choose the row aligned with the pixel being processed, starting at 0.",
  "#filters-feDiffuseLightingDiffuseConstantAttribute":
    "Set how strongly the surface reflects diffuse light.",
  "#filters-feDiffuseLightingKernelUnitLengthAttribute":
    "Set the horizontal and vertical sampling distances used to calculate the surface slope.",
  "#filters-feDiffuseLightingSurfaceScaleAttribute":
    "Set how much height each opacity value represents.",
  "#filters-feDisplacementMapIn2Attribute":
    "Choose the image that controls how pixels move.",
  "#filters-feDisplacementMapScaleAttribute":
    "Set the strength and direction of the displacement.",
  "#filters-feDisplacementMapXChannelSelectorAttribute":
    "Choose the channel that controls horizontal movement.",
  "#filters-feDisplacementMapYChannelSelectorAttribute":
    "Choose the channel that controls vertical movement.",
  "#filters-feDistantLightAzimuthAttribute":
    "Set the light’s direction clockwise from the horizontal axis, in degrees.",
  "#filters-feDistantLightElevationAttribute":
    "Set the light’s angle above the image plane, in degrees.",
  "#filters-feGaussianBlurStdDeviationAttribute":
    "Set the blur amount. Use two values for separate horizontal and vertical blur.",
  "#filters-feImageElementHrefAttribute":
    "Reference the image source to use in this filter step.",
  "#filters-feMorphologyOperatorAttribute":
    "Choose whether to shrink or expand shapes in the image.",
  "#filters-feMorphologyRadiusAttribute":
    "Set how far the filter samples horizontally and vertically.",
  "#filters-feOffsetDxAttribute": "Move the input image horizontally.",
  "#filters-feOffsetDyAttribute": "Move the input image vertically.",
  "#filters-fePointLightXAttribute":
    "Set the horizontal position of the point light.",
  "#filters-fePointLightYAttribute":
    "Set the vertical position of the point light.",
  "#filters-fePointLightZAttribute":
    "Set the point light’s distance from the image plane.",
  "#filters-feSpecularLightingKernelUnitLengthAttribute":
    "Set the horizontal and vertical sampling distances used to calculate the surface slope.",
  "#filters-feSpecularLightingSpecularConstantAttribute":
    "Set the strength of the reflected highlights.",
  "#filters-feSpecularLightingSpecularExponentAttribute":
    "Set how tightly the highlights are focused.",
  "#filters-feSpecularLightingSurfaceScaleAttribute":
    "Set how much height each opacity value represents.",
  "#filters-feSpotLightLimitingConeAngleAttribute":
    "Set the angle in degrees from the spotlight’s axis to the edge of its beam.",
  "#filters-feSpotLightPointsAtXAttribute":
    "Set the horizontal position the spotlight points toward.",
  "#filters-feSpotLightPointsAtYAttribute":
    "Set the vertical position the spotlight points toward.",
  "#filters-feSpotLightPointsAtZAttribute":
    "Set the depth the spotlight points toward.",
  "#filters-feSpotLightSpecularExponentAttribute":
    "Set how tightly the spotlight focuses its light around the beam’s axis.",
  "#filters-feSpotLightXAttribute":
    "Set the horizontal position of the spotlight.",
  "#filters-feSpotLightYAttribute":
    "Set the vertical position of the spotlight.",
  "#filters-feSpotLightZAttribute":
    "Set the spotlight’s distance from the image plane.",
  "#filters-feTurbulenceBaseFrequencyAttribute":
    "Set the scale of the noise pattern. Higher frequencies create smaller features.",
  "#filters-feTurbulenceNumOctavesAttribute":
    "Choose how many layers of detail to add to the noise.",
  "#filters-feTurbulenceSeedAttribute":
    "Set the starting number that determines the noise pattern.",
  "#filters-feTurbulenceStitchTilesAttribute":
    "Choose whether the edges of repeated noise tiles should match.",
  "#filters-feTurbulenceTypeAttribute":
    "Choose between turbulence and fractal noise.",
  "#interact-CursorProperty":
    "Choose the cursor shown when the pointer is over the element.",
  "#interact-PointerEventsProperty":
    "Choose which parts of the element respond to pointer events.",
  "#interact-ZoomAndPanAttribute":
    "Indicate whether the SVG viewer should allow zooming and panning for this view.",
  "#linking-ViewElementViewTargetAttribute":
    "Identify the element associated with this view.",
  "#linking-XLinkActuateAttribute":
    "Describe when an XLink-aware viewer should follow the link.",
  "#linking-XLinkArcRoleAttribute":
    "Enter a URI that describes the relationship between this element and the linked resource.",
  "#linking-XLinkRoleAttribute":
    "Enter a URI that describes the role of the linked resource.",
  "#linking-XLinkShowAttribute":
    "Describe how an XLink-aware viewer should display the linked resource.",
  "#linking-XLinkTitleAttribute":
    "Describe the link or linked resource in plain language.",
  "#linking-XLinkTypeAttribute": "Identify the link as a simple XLink link.",
  "#masking-ClipPathElementClipPathUnitsAttribute":
    "Choose the coordinate system for the shapes inside the clipping path.",
  "#masking-ClipPathProperty":
    "Reference the shape that limits which parts of the element are visible.",
  "#masking-ClipProperty":
    "Set a rectangular clipping area for a viewport, pattern or marker.",
  "#masking-ClipRuleProperty":
    "Choose how overlapping paths determine the inside of a clipping shape.",
  "#masking-MaskElementHeightAttribute": "Set the height of the mask region.",
  "#masking-MaskElementMaskContentUnitsAttribute":
    "Choose the coordinate system for the content inside the mask.",
  "#masking-MaskElementMaskUnitsAttribute":
    "Choose the coordinate system for the position and size of the mask region.",
  "#masking-MaskElementWidthAttribute": "Set the width of the mask region.",
  "#masking-MaskElementXAttribute":
    "Position the left edge of the mask region.",
  "#masking-MaskElementYAttribute": "Position the top edge of the mask region.",
  "#masking-MaskProperty":
    "Reference a mask to control which parts of the element show through.",
  "#masking-OpacityProperty":
    "Set the transparency of the whole element, including its children.",
  "#masking-OverflowProperty":
    "Choose how to handle content outside the viewport.",
  "#painting-ColorInterpolationFiltersProperty":
    "Choose the color space for filter steps that combine or adjust colors.",
  "#painting-ColorInterpolationProperty":
    "Choose the color space for gradients, color animations and blending.",
  "#painting-ColorRenderingProperty":
    "Suggest whether to favor speed or accuracy when mixing colors.",
  "#painting-DisplayProperty":
    "Choose whether to render this element and its children directly.",
  "#painting-FillOpacityProperty": "Set how opaque the fill is.",
  "#painting-FillProperty":
    "Choose a color, gradient or pattern for the inside of shapes or text, or leave it unfilled.",
  "#painting-FillRuleProperty":
    "Choose how overlapping paths determine which areas are filled.",
  "#painting-ImageRenderingProperty":
    "Suggest whether to favor speed or quality when rendering images.",
  "#painting-MarkerElementRefXAttribute":
    "Set the horizontal point on the marker that aligns with the path.",
  "#painting-MarkerElementRefYAttribute":
    "Set the vertical point on the marker that aligns with the path.",
  "#painting-MarkerEndProperty": "Choose a marker for the end of the path.",
  "#painting-MarkerHeightAttribute": "Set the height of the marker’s viewport.",
  "#painting-MarkerMidProperty":
    "Choose a marker for each interior vertex of the path.",
  "#painting-MarkerStartProperty": "Choose a marker for the start of the path.",
  "#painting-MarkerUnitsAttribute":
    "Choose whether marker dimensions scale with stroke width or use the current coordinate system.",
  "#painting-MarkerWidthAttribute": "Set the width of the marker’s viewport.",
  "#painting-OrientAttribute":
    "Set the marker’s angle or align it automatically with the path.",
  "#painting-ShapeRenderingProperty":
    "Tell the renderer whether to favor speed, crisp edges or precise shapes.",
  "#painting-StrokeDasharrayProperty":
    "List alternating dash and gap lengths for the outline.",
  "#painting-StrokeDashoffsetProperty":
    "Shift where the dash pattern starts along the outline.",
  "#painting-StrokeLinecapProperty":
    "Choose the shape of the ends of open lines and dashes.",
  "#painting-StrokeLinejoinProperty":
    "Choose how line segments meet at corners.",
  "#painting-StrokeMiterlimitProperty":
    "Set how far a sharp corner can extend relative to the stroke width.",
  "#painting-StrokeOpacityProperty": "Set how opaque the outline is.",
  "#painting-StrokeProperty":
    "Choose the color, gradient or pattern for the outline, or remove it.",
  "#painting-StrokeWidthProperty": "Set the thickness of the outline.",
  "#painting-TextRenderingProperty":
    "Tell the renderer whether to favor speed, readability or precise text shapes.",
  "#painting-VisibilityProperty":
    "Show or hide the element without removing it from the rendering tree.",
  "#paths-DAttribute": "Enter the drawing commands that define the path.",
  "#paths-PathLengthAttribute":
    "Set the reference length used for distance calculations along the path.",
  "#pservers-LinearGradientElementGradientTransformAttribute":
    "Transform the gradient without changing the shape it fills.",
  "#pservers-LinearGradientElementGradientUnitsAttribute":
    "Choose the coordinate system for the gradient’s start and end points.",
  "#pservers-LinearGradientElementHrefAttribute":
    "Reference another gradient in this SVG to supply missing settings and color stops.",
  "#pservers-LinearGradientElementSpreadMethodAttribute":
    "Choose how the gradient continues beyond its first and last stops.",
  "#pservers-LinearGradientElementX1Attribute":
    "Set the horizontal position where the gradient starts.",
  "#pservers-LinearGradientElementX2Attribute":
    "Set the horizontal position where the gradient ends.",
  "#pservers-LinearGradientElementY1Attribute":
    "Set the vertical position where the gradient starts.",
  "#pservers-LinearGradientElementY2Attribute":
    "Set the vertical position where the gradient ends.",
  "#pservers-PatternElementHeightAttribute":
    "Set the height of each repeating tile.",
  "#pservers-PatternElementHrefAttribute":
    "Reference another pattern in this SVG to supply missing settings and content.",
  "#pservers-PatternElementPatternContentUnitsAttribute":
    "Choose the coordinate system for content inside each tile.",
  "#pservers-PatternElementPatternTransformAttribute":
    "Transform the pattern without changing the shape it fills.",
  "#pservers-PatternElementPatternUnitsAttribute":
    "Choose the coordinate system for the position and size of each tile.",
  "#pservers-PatternElementWidthAttribute":
    "Set the width of each repeating tile.",
  "#pservers-PatternElementXAttribute":
    "Position the left edge of the first tile.",
  "#pservers-PatternElementYAttribute":
    "Position the top edge of the first tile.",
  "#pservers-RadialGradientElementCXAttribute":
    "Set the horizontal position of the gradient’s center.",
  "#pservers-RadialGradientElementCYAttribute":
    "Set the vertical position of the gradient’s center.",
  "#pservers-RadialGradientElementFXAttribute":
    "Set the horizontal position where the radial gradient starts.",
  "#pservers-RadialGradientElementFYAttribute":
    "Set the vertical position where the radial gradient starts.",
  "#pservers-RadialGradientElementGradientTransformAttribute":
    "Transform the gradient without changing the shape it fills.",
  "#pservers-RadialGradientElementGradientUnitsAttribute":
    "Choose the coordinate system for the gradient’s center, focal point and radius.",
  "#pservers-RadialGradientElementHrefAttribute":
    "Reference another gradient in this SVG to supply missing settings and color stops.",
  "#pservers-RadialGradientElementRAttribute":
    "Set the radius of the outer circle of the gradient.",
  "#pservers-RadialGradientElementSpreadMethodAttribute":
    "Choose how the gradient continues beyond its outer circle.",
  "#pservers-StopColorProperty":
    "Choose the color at this point in the gradient.",
  "#pservers-StopElementOffsetAttribute":
    "Set where this color appears along the gradient.",
  "#pservers-StopOpacityProperty": "Set how opaque this gradient stop is.",
  "#script-ContentScriptTypeAttribute":
    "Identify the default scripting language for event handlers in this SVG.",
  "#shapes-CircleElementCXAttribute":
    "Set the horizontal position of the circle’s center.",
  "#shapes-CircleElementCYAttribute":
    "Set the vertical position of the circle’s center.",
  "#shapes-CircleElementRAttribute": "Set the circle’s radius.",
  "#shapes-EllipseElementCXAttribute":
    "Set the horizontal position of the ellipse’s center.",
  "#shapes-EllipseElementCYAttribute":
    "Set the vertical position of the ellipse’s center.",
  "#shapes-EllipseElementRXAttribute":
    "Set the horizontal radius of the ellipse.",
  "#shapes-EllipseElementRYAttribute":
    "Set the vertical radius of the ellipse.",
  "#shapes-LineElementX1Attribute":
    "Set the horizontal position of the line’s starting point.",
  "#shapes-LineElementX2Attribute":
    "Set the horizontal position of the line’s endpoint.",
  "#shapes-LineElementY1Attribute":
    "Set the vertical position of the line’s starting point.",
  "#shapes-LineElementY2Attribute":
    "Set the vertical position of the line’s endpoint.",
  "#shapes-PolygonElementPointsAttribute":
    "List the corner coordinates in pairs. The last point connects back to the first.",
  "#shapes-PolylineElementPointsAttribute":
    "List the coordinates in pairs to draw connected line segments.",
  "#shapes-RectElementHeightAttribute": "Set the rectangle’s height.",
  "#shapes-RectElementRXAttribute":
    "Set the horizontal radius of the rectangle’s rounded corners.",
  "#shapes-RectElementRYAttribute":
    "Set the vertical radius of the rectangle’s rounded corners.",
  "#shapes-RectElementWidthAttribute": "Set the rectangle’s width.",
  "#shapes-RectElementXAttribute": "Position the left edge of the rectangle.",
  "#shapes-RectElementYAttribute": "Position the top edge of the rectangle.",
  "#struct-ExternalResourcesRequiredAttribute":
    "Indicate whether the element needs external resources before it can render.",
  "#struct-IDAttribute":
    "Give this element a unique identifier for links, styles and references.",
  "#struct-ImageElementHeightAttribute":
    "Set the height available for the image.",
  "#struct-ImageElementHrefAttribute":
    "Enter the address of the image to display.",
  "#struct-ImageElementWidthAttribute":
    "Set the width available for the image.",
  "#struct-ImageElementXAttribute": "Position the left edge of the image.",
  "#struct-ImageElementYAttribute": "Position the top edge of the image.",
  "#struct-RequiredExtensionsAttribute":
    "List the extension identifiers required to process this element, separated by spaces.",
  "#struct-RequiredFeaturesAttribute":
    "List the SVG feature identifiers required to process this element, separated by spaces.",
  "#struct-SVGElementBaseProfileAttribute":
    "Identify the minimum SVG profile the author intended for this document.",
  "#struct-SVGElementHeightAttribute":
    "Set the SVG’s intrinsic height or the height of a nested SVG viewport.",
  "#struct-SVGElementVersionAttribute":
    "Identify the version of SVG this document follows.",
  "#struct-SVGElementWidthAttribute":
    "Set the SVG’s intrinsic width or the width of a nested SVG viewport.",
  "#struct-SVGElementXAttribute":
    "Position the left edge of a nested SVG viewport.",
  "#struct-SVGElementYAttribute":
    "Position the top edge of a nested SVG viewport.",
  "#struct-SystemLanguageAttribute":
    "List the preferred languages that match this content.",
  "#struct-UseElementHeightAttribute":
    "Set the height of the area used to display a referenced SVG or symbol.",
  "#struct-UseElementHrefAttribute": "Reference the SVG element to reuse.",
  "#struct-UseElementWidthAttribute":
    "Set the width of the area used to display a referenced SVG or symbol.",
  "#struct-UseElementXAttribute": "Move the referenced content horizontally.",
  "#struct-UseElementYAttribute": "Move the referenced content vertically.",
  "#struct-XMLBaseAttribute":
    "Set the base URL for resolving relative references in XML.",
  "#struct-XMLLangAttribute":
    "Identify the language of this element’s content.",
  "#struct-XMLSpaceAttribute": "Choose how XML whitespace is handled in text.",
  "#styling-ClassAttribute":
    "Assign one or more CSS classes separated by spaces.",
  "#styling-ContentStyleTypeAttribute":
    "Identify the default style sheet language for styles that omit their own type.",
  "#text-AlignmentBaselineProperty":
    "Choose which baseline aligns this text with its parent.",
  "#text-BaselineShiftProperty": "Move the text above or below its baseline.",
  "#text-DirectionProperty":
    "Set the base direction for text, such as left to right or right to left.",
  "#text-DominantBaselineProperty":
    "Choose the main baseline used to position text.",
  "#text-FontFamilyProperty": "List the fonts to try, in order of preference.",
  "#text-FontSizeAdjustProperty":
    "Adjust the font size to keep lowercase letters at a similar height when fonts change.",
  "#text-FontSizeProperty": "Set the size of the text.",
  "#text-FontStretchProperty":
    "Choose a narrower or wider version of the font.",
  "#text-FontStyleProperty": "Choose a normal, italic or oblique font style.",
  "#text-FontVariantProperty":
    "Choose between regular letters and small capitals.",
  "#text-FontWeightProperty": "Set how light or bold the text appears.",
  "#text-GlyphOrientationHorizontalProperty":
    "Set the rotation of characters in horizontal text to 0, 90, 180 or 270 degrees.",
  "#text-GlyphOrientationVerticalProperty":
    "Choose automatic character orientation or set a rotation angle for vertical text.",
  "#text-KerningProperty":
    "Use the font’s spacing for letter pairs or specify a fixed adjustment.",
  "#text-LetterSpacingProperty": "Set the extra space between characters.",
  "#text-TSpanElementDXAttribute":
    "Shift characters in this span horizontally from their current positions.",
  "#text-TSpanElementDYAttribute":
    "Shift characters in this span vertically from their current positions.",
  "#text-TSpanElementRotateAttribute":
    "Set rotation angles for the characters in this span.",
  "#text-TSpanElementTextLengthAttribute":
    "Set the target length of the text in this span.",
  "#text-TSpanElementXAttribute":
    "Set horizontal positions for characters in this span.",
  "#text-TSpanElementYAttribute":
    "Set vertical positions for characters in this span.",
  "#text-TextAnchorProperty":
    "Align the start, middle or end of the text with its anchor point.",
  "#text-TextDecorationProperty":
    "Add a line above, below or through the text.",
  "#text-TextElementDXAttribute":
    "Shift characters horizontally from their current positions.",
  "#text-TextElementDYAttribute":
    "Shift characters vertically from their current positions.",
  "#text-TextElementLengthAdjustAttribute":
    "Choose whether to adjust spacing alone or also stretch characters to fit the target length.",
  "#text-TextElementRotateAttribute": "Set rotation angles for the characters.",
  "#text-TextElementTextLengthAttribute": "Set the target length of the text.",
  "#text-TextElementXAttribute": "Set horizontal positions for the characters.",
  "#text-TextElementYAttribute": "Set vertical positions for the characters.",
  "#text-TextPathElementHrefAttribute":
    "Reference the path that the text follows.",
  "#text-TextPathElementMethodAttribute":
    "Choose whether characters keep their shape or stretch to follow the path.",
  "#text-TextPathElementSpacingAttribute":
    "Choose whether to follow the specified character spacing or let the viewer adjust it along the path.",
  "#text-TextPathElementStartOffsetAttribute":
    "Set where the text starts along the path.",
  "#text-UnicodeBidiProperty":
    "Control the order of mixed left-to-right and right-to-left text.",
  "#text-WordSpacingProperty": "Set the extra space between words.",
  "#text-WritingModeProperty":
    "Choose whether text flows horizontally or vertically.",
};
