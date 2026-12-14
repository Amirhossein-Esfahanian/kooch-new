using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Kooch.Api.Exceptions;
using Kooch.Api.Services.MediaStorage;
using Kooch.Api.Services.Svg;
using Kooch.Api.Services;

namespace Kooch.Api.Filters;

public class ApiExceptionFilter : IExceptionFilter
{
    public void OnException(ExceptionContext context)
    {
        if (context.Exception is PricingUndoConflictException pricingUndo)
        {
            context.Result = new ConflictObjectResult(new { message = pricingUndo.Message, code = pricingUndo.Code, preview = pricingUndo.Preview });
            context.ExceptionHandled = true;
            return;
        }
        if (context.Exception is InventoryUndoConflictException undo)
        {
            context.Result = new ConflictObjectResult(new { message = undo.Message, code = undo.Code, preview = undo.Preview });
            context.ExceptionHandled = true;
            return;
        }
        if (context.Exception is InventoryDateValidationException datedInventory)
        {
            context.Result = new BadRequestObjectResult(new { message = datedInventory.Message,
                code = datedInventory.Code, inventory = datedInventory.Inventory });
            context.ExceptionHandled = true;
            return;
        }
        if (context.Exception is RoomPhysicalCapacityConflictException physical)
        {
            context.Result = new ObjectResult(new { message = physical.Message, code = physical.Code, preview = physical.Preview })
            { StatusCode = physical.IsStale ? StatusCodes.Status409Conflict : StatusCodes.Status400BadRequest };
            context.ExceptionHandled = true;
            return;
        }
        if (context.Exception is InventoryAdjustmentConflictException inventory)
        {
            context.Result = new ObjectResult(new { message = inventory.Message, code = inventory.Code, preview = inventory.Preview })
            { StatusCode = inventory.IsStale ? StatusCodes.Status409Conflict : StatusCodes.Status400BadRequest };
            context.ExceptionHandled = true;
            return;
        }
        if (context.Exception is ManualPaymentReviewException review)
        {
            context.Result = new ConflictObjectResult(new { message = review.Message, code = review.Code });
            context.ExceptionHandled = true;
            return;
        }
        if (context.Exception is ManualBookingReviewChangedException reviewChanged)
        {
            context.Result = new ConflictObjectResult(new { message = reviewChanged.Message, code = "ManualBookingReviewChanged" });
            context.ExceptionHandled = true;
            return;
        }

        if (context.Exception is SvgSanitizationException svgException)
        {
            context.Result = new BadRequestObjectResult(new
            {
                message = SvgSanitizationMessages.For(svgException.Failure)
            });
            context.ExceptionHandled = true;
            return;
        }

        if (context.Exception is MediaStagingException)
        {
            context.Result = new BadRequestObjectResult(new
            {
                message = "توکن بارگذاری SVG معتبر نیست یا منقضی شده است."
            });
            context.ExceptionHandled = true;
            return;
        }

        if (context.Exception is PropertyActivationException activationException)
        {
            context.Result = new ObjectResult(new
            {
                message = activationException.Message,
                completion = activationException.Completion
            })
            {
                StatusCode = StatusCodes.Status409Conflict
            };
            context.ExceptionHandled = true;
            return;
        }

        var statusCode = context.Exception switch
        {
            PropertyDirectBookingContextUnavailableException => StatusCodes.Status503ServiceUnavailable,
            ReviewInvitationPreferencesUnavailableException => StatusCodes.Status503ServiceUnavailable,
            KeyNotFoundException => StatusCodes.Status404NotFound,
            UnauthorizedAccessException => StatusCodes.Status403Forbidden,
            InvalidOperationException => StatusCodes.Status409Conflict,
            ArgumentException => StatusCodes.Status400BadRequest,
            _ => 0
        };

        if (statusCode == 0)
        {
            return;
        }

        context.Result = new ObjectResult(new { message = context.Exception.Message })
        {
            StatusCode = statusCode
        };
        context.ExceptionHandled = true;
    }
}
