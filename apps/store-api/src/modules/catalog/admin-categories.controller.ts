import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common'
import { CategoryFormSchema } from '@repo/types/category'
import { LocalAdminGuard } from '../auth/local-session.guard'
import { CatalogService } from './catalog.service'

function parseCategoryId(value: string) {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    throw new BadRequestException({ error: 'Invalid category ID' })
  }
  return id
}

function parseCategory(body: unknown) {
  const parsed = CategoryFormSchema.safeParse(body)
  if (!parsed.success) {
    throw new BadRequestException({
      error: 'Invalid category',
      issues: parsed.error.issues,
    })
  }
  return parsed.data
}

@Controller('categories')
@UseGuards(LocalAdminGuard)
export class AdminCategoriesController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('admin')
  @Header('Cache-Control', 'private, no-store')
  listCategories() {
    return this.catalog.listAdminCategories()
  }

  @Post()
  createCategory(@Body() body: unknown) {
    return this.catalog.createCategory(parseCategory(body))
  }

  @Put(':id')
  updateCategory(@Param('id') id: string, @Body() body: unknown) {
    return this.catalog.updateCategory(parseCategoryId(id), parseCategory(body))
  }

  @Delete(':id')
  deleteCategory(@Param('id') id: string) {
    return this.catalog.deleteCategory(parseCategoryId(id))
  }
}
