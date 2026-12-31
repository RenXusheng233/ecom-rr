'use client'

import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from './ui/sheet'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from './ui/form'
import { Input } from './ui/input'
import { Button } from './ui/button'
import { Textarea } from './ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select'
import { Checkbox } from './ui/checkbox'
import ProductImageField, { type UploadFeedback } from './ProductImageField'
import type { CategoryType } from '@repo/types'
import {
  ProductWriteSchema,
  COLORS,
  SIZES,
  type ProductFormInput,
  type ProductWriteInput,
} from '@repo/types/product-form'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import {
  useAdminRequest,
  useCatalogWrite,
  useAdminQuery,
} from '@/hooks/use-admin-api'
import { uploadProductImage } from '@/lib/product-image-upload'

type ProductFormProps = {
  product?: { id: number; fields: ProductFormInput }
  onSaved?: () => void
  onSavingChange?: (saving: boolean) => void
}

export default function ProductForm({
  product,
  onSaved,
  onSavingChange,
}: ProductFormProps) {
  const formId = useId()
  const [uploadingColors, setUploadingColors] = useState<string[]>([])
  const [uploads, setUploads] = useState<Record<string, UploadFeedback>>({})
  const form = useForm<ProductWriteInput>({
    resolver: zodResolver(ProductWriteSchema),
    defaultValues: product?.fields ?? {
      name: '',
      shortDescription: '',
      description: '',
      price: 0,
      categorySlug: '',
      colors: [],
      sizes: [],
      images: {},
    },
  })

  const {
    control,
    formState: { dirtyFields, isDirty },
  } = form

  const {
    data: categoryData,
    isError: categoryError,
    refetch,
  } = useAdminQuery('/categories/admin')
  const selectedColors = form.watch('colors')
  const request = useAdminRequest()
  const write = useCatalogWrite()
  const failureMessage = product
    ? 'Failed to update product'
    : 'Failed to add product'
  const mutation = useMutation({
    onMutate: () => onSavingChange?.(true),
    mutationFn: async (data: Partial<ProductWriteInput>) => {
      await write(product ? `/products/${product.id}` : '/products', {
        method: product ? 'PUT' : 'POST',
        body: data,
      })
    },
    onSuccess: () => {
      toast.success(
        product
          ? 'Product updated successfully!'
          : 'Product added successfully!',
      )
      onSaved?.()
    },
    onError: (error) => {
      toast.error(error.message || failureMessage)
    },
    onSettled: () => onSavingChange?.(false),
  })

  function submit(data: ProductWriteInput) {
    if (uploadingColors.length || mutation.isPending) return

    const selected = new Set<string>(data.colors)
    const images = Object.fromEntries(
      Object.entries(data.images).filter(([color]) => selected.has(color)),
    )
    if (!product) {
      mutation.mutate({ ...data, images })
      return
    }

    const fields = Object.keys(dirtyFields) as (keyof ProductWriteInput)[]
    if (fields.length) {
      const changes = Object.fromEntries(
        fields.map((field) => [field, data[field]]),
      )
      if (dirtyFields.colors || dirtyFields.images) changes.images = images
      mutation.mutate(changes)
    }
  }

  async function uploadImage(file: File, color: string) {
    if (uploadingColors.includes(color)) return
    setUploadingColors((pending) => [...pending, color])
    try {
      const receipt = await uploadProductImage(file, request)
      form.setValue(
        'images',
        { ...form.getValues('images'), [color]: receipt },
        {
          shouldDirty: true,
          shouldValidate: true,
        },
      )
      setUploads((previous) => ({ ...previous, [color]: { name: file.name } }))
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to upload image'
      setUploads((previous) => ({
        ...previous,
        [color]: { ...previous[color], error: message },
      }))
    } finally {
      setUploadingColors((pending) =>
        pending.filter((value) => value !== color),
      )
    }
  }

  const renderFormInputField = (
    name: 'name' | 'shortDescription' | 'description',
    label: string,
  ) => (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            {name === 'description' ? (
              <Textarea {...field} disabled={mutation.isPending} />
            ) : (
              <Input type="text" {...field} disabled={mutation.isPending} />
            )}
          </FormControl>
          {name === 'shortDescription' && (
            <FormDescription>
              Shown on product cards. Up to 60 characters.
            </FormDescription>
          )}
          <FormMessage />
        </FormItem>
      )}
    />
  )

  return (
    <SheetContent className="w-full gap-0 sm:max-w-lg">
      <SheetHeader className="border-b">
        <SheetTitle>{product ? 'Edit product' : 'Add product'}</SheetTitle>
        <SheetDescription>
          Set product details, sizes and an image for each color.
        </SheetDescription>
      </SheetHeader>
      <Form {...form}>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={form.handleSubmit(submit)}
        >
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
            {renderFormInputField('name', 'Product name')}
            {renderFormInputField('shortDescription', 'Short description')}
            {renderFormInputField('description', 'Description')}
            <FormField
              control={control}
              name="price"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Price</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      {...field}
                      disabled={mutation.isPending}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                    />
                  </FormControl>
                  <FormDescription>
                    Enter a whole dollar amount in USD.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {categoryError && (
              <div role="alert">
                Unable to load categories.{' '}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void refetch()}
                >
                  Try again
                </Button>
              </div>
            )}
            {categoryData && (
              <FormField
                control={control}
                name="categorySlug"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Category</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value}
                      disabled={mutation.isPending}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select a category" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {categoryData?.map((cat: CategoryType) => (
                          <SelectItem key={cat.id} value={cat.slug}>
                            {cat.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      Select the category of the product.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={control}
              name="sizes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Sizes</FormLabel>
                  <FormControl>
                    <div className="grid grid-cols-3 gap-3 my-2 sm:grid-cols-5">
                      {SIZES.map((size) => (
                        <div key={size} className="flex items-center gap-2">
                          <Checkbox
                            id={`${formId}-size-${size}`}
                            disabled={mutation.isPending}
                            checked={field.value?.includes(size)}
                            onCheckedChange={(check) => {
                              const currValues = field.value || []
                              field.onChange(
                                check
                                  ? [...currValues, size]
                                  : currValues.filter((val) => val !== size),
                              )
                            }}
                          />
                          <label
                            htmlFor={`${formId}-size-${size}`}
                            className="cursor-pointer text-sm uppercase"
                          >
                            {size}
                          </label>
                        </div>
                      ))}
                    </div>
                  </FormControl>
                  <FormDescription>
                    Select the available sizes for the product.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name="colors"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Colors</FormLabel>
                  <FormControl>
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3 my-2 sm:grid-cols-3">
                        {COLORS.map((color) => (
                          <div key={color} className="flex items-center gap-2">
                            <Checkbox
                              id={`${formId}-color-${color}`}
                              disabled={
                                mutation.isPending ||
                                uploadingColors.includes(color)
                              }
                              checked={field.value?.includes(color)}
                              onCheckedChange={(check) => {
                                const currValues = field.value || []
                                field.onChange(
                                  check
                                    ? [...currValues, color]
                                    : currValues.filter((val) => val !== color),
                                )
                              }}
                            />
                            <label
                              htmlFor={`${formId}-color-${color}`}
                              className="flex cursor-pointer items-center gap-2 text-sm capitalize"
                            >
                              <div
                                className="size-3 rounded-full border"
                                style={{ backgroundColor: color }}
                              />
                              {color}
                            </label>
                          </div>
                        ))}
                      </div>
                    </div>
                  </FormControl>
                  <FormDescription>
                    Select the available colors for the product.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name="images"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Images</FormLabel>
                  <FormDescription>
                    {selectedColors.length
                      ? 'Upload one image for each selected color.'
                      : 'Select a color above to add its image.'}
                  </FormDescription>
                  <FormControl>
                    <div className="min-w-0 divide-y">
                      {selectedColors.map((color) => (
                        <ProductImageField
                          key={color}
                          color={color}
                          hasImage={Boolean(field.value?.[color])}
                          uploading={uploadingColors.includes(color)}
                          disabled={mutation.isPending}
                          feedback={uploads[color]}
                          onUpload={(file) => void uploadImage(file, color)}
                        />
                      ))}
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <div className="flex justify-end border-t p-4">
            <Button
              type="submit"
              disabled={
                mutation.isPending ||
                uploadingColors.length > 0 ||
                (Boolean(product) && !isDirty)
              }
              className="disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {mutation.isPending
                ? 'Saving...'
                : product
                  ? 'Save changes'
                  : 'Add product'}
            </Button>
          </div>
        </form>
      </Form>
    </SheetContent>
  )
}
